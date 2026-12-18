import { Pool, PoolClient } from 'pg';
import { tokenize } from '../common/text';
import {
  Account,
  BotSettings,
  ChunkHit,
  ConversationMessage,
  ConversationQuery,
  ConversationSummary,
  ConversationTurn,
  DocumentRecord,
  Feedback,
  Handoff,
  NewChunk,
  PageText,
  Passage,
  Session,
  Store,
  TurnSource,
  UnansweredQuestion,
} from './types';

interface AccountRow {
  id: string;
  bot_id: string;
  email: string;
  name: string;
  role: Account['role'];
  password_hash: string | null;
  failed_sign_ins: number;
  locked_until: Date | null;
  invite_token_hash: string | null;
  invite_expires_at: Date | null;
  created_at: Date;
  last_sign_in_at: Date | null;
}

const toAccount = (row: AccountRow): Account => ({
  id: row.id,
  botId: row.bot_id,
  email: row.email,
  name: row.name,
  role: row.role,
  passwordHash: row.password_hash,
  failedSignIns: row.failed_sign_ins,
  lockedUntil: row.locked_until,
  inviteTokenHash: row.invite_token_hash,
  inviteExpiresAt: row.invite_expires_at,
  createdAt: row.created_at,
  lastSignInAt: row.last_sign_in_at,
});

/** Account fields and their columns, for partial updates. */
const ACCOUNT_COLUMNS: Record<string, string> = {
  email: 'email',
  name: 'name',
  role: 'role',
  passwordHash: 'password_hash',
  failedSignIns: 'failed_sign_ins',
  lockedUntil: 'locked_until',
  inviteTokenHash: 'invite_token_hash',
  inviteExpiresAt: 'invite_expires_at',
  lastSignInAt: 'last_sign_in_at',
};

/** pgvector accepts a vector as the text '[1,2,3]'. */
const toVector = (values: number[]) => `[${values.join(',')}]`;

interface DocumentRow {
  id: string;
  bot_id: string;
  filename: string;
  mime_type: string;
  size_bytes: string | number;
  status: DocumentRecord['status'];
  error: string | null;
  page_count: number;
  chunk_count: number;
  created_at: Date;
  updated_at: Date;
}

const toDocument = (row: DocumentRow): DocumentRecord => ({
  id: row.id,
  botId: row.bot_id,
  filename: row.filename,
  mimeType: row.mime_type,
  sizeBytes: Number(row.size_bytes),
  status: row.status,
  error: row.error,
  pageCount: row.page_count,
  chunkCount: row.chunk_count,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/**
 * Postgres + pgvector store. Works on any Postgres 15+ with the vector extension:
 * Docker (pgvector/pgvector:pg16), Neon free tier or Supabase free tier.
 */
export class PgStore implements Store {
  private readonly pool: Pool;

  constructor(
    connectionString: string,
    private readonly dimensions: number,
  ) {
    this.pool = new Pool({ connectionString, max: 5 });
  }

  /**
   * Creates tables on first start. A real migration tool (for example node-pg-migrate)
   * is planned for milestone M5; idempotent DDL keeps the starter simple.
   */
  async init(): Promise<void> {
    await this.pool.query('CREATE EXTENSION IF NOT EXISTS vector');
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS documents (
        id          uuid PRIMARY KEY,
        bot_id      text NOT NULL,
        filename    text NOT NULL,
        mime_type   text NOT NULL,
        size_bytes  bigint NOT NULL,
        status      text NOT NULL CHECK (status IN ('queued', 'processing', 'ready', 'failed')),
        error       text,
        page_count  integer NOT NULL DEFAULT 0,
        chunk_count integer NOT NULL DEFAULT 0,
        pages       jsonb NOT NULL DEFAULT '[]'::jsonb,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS documents_bot_idx ON documents (bot_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS chunks (
        id          bigserial PRIMARY KEY,
        bot_id      text NOT NULL,
        document_id uuid NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
        ordinal     integer NOT NULL,
        page        integer NOT NULL,
        text        text NOT NULL,
        embedding   vector(${this.dimensions}) NOT NULL,
        tsv         tsvector GENERATED ALWAYS AS (to_tsvector('simple', text)) STORED
      );
      CREATE INDEX IF NOT EXISTS chunks_document_idx ON chunks (document_id);
      CREATE INDEX IF NOT EXISTS chunks_bot_idx ON chunks (bot_id);
      CREATE INDEX IF NOT EXISTS chunks_tsv_idx ON chunks USING gin (tsv);
      CREATE INDEX IF NOT EXISTS chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);

      CREATE TABLE IF NOT EXISTS conversations (
        id         uuid PRIMARY KEY,
        bot_id     text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS messages (
        id               bigserial PRIMARY KEY,
        bot_id           text NOT NULL,
        conversation_id  uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
        question         text NOT NULL,
        answer           text NOT NULL,
        source_chunk_ids text[] NOT NULL DEFAULT '{}',
        found            boolean NOT NULL,
        created_at       timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS messages_unanswered_idx ON messages (bot_id, created_at DESC) WHERE NOT found;
      CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages (conversation_id, created_at);

      -- Added after the first release: ADD COLUMN IF NOT EXISTS keeps older databases working.
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS turn_id  uuid;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS sources  jsonb NOT NULL DEFAULT '[]'::jsonb;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS source   text NOT NULL DEFAULT 'visitor';
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS feedback text;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS handoff  jsonb;
      CREATE INDEX IF NOT EXISTS messages_turn_idx ON messages (conversation_id, turn_id);

      CREATE TABLE IF NOT EXISTS accounts (
        id                uuid PRIMARY KEY,
        bot_id            text NOT NULL,
        email             text NOT NULL,
        name              text NOT NULL,
        role              text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
        password_hash     text,
        failed_sign_ins   integer NOT NULL DEFAULT 0,
        locked_until      timestamptz,
        invite_token_hash text,
        invite_expires_at timestamptz,
        created_at        timestamptz NOT NULL DEFAULT now(),
        last_sign_in_at   timestamptz
      );
      CREATE UNIQUE INDEX IF NOT EXISTS accounts_email_idx ON accounts (bot_id, lower(email));
      CREATE INDEX IF NOT EXISTS accounts_invite_idx ON accounts (invite_token_hash);

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash text PRIMARY KEY,
        account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        bot_id     text NOT NULL,
        expires_at timestamptz NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_account_idx ON sessions (account_id);

      CREATE TABLE IF NOT EXISTS bots (
        id         text PRIMARY KEY,
        settings   jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    // Fail early and clearly if the table was made for another embedding model.
    const { rows } = await this.pool.query<{ type: string }>(`
      SELECT format_type(atttypid, atttypmod) AS type
      FROM pg_attribute WHERE attrelid = 'chunks'::regclass AND attname = 'embedding'`);
    const expected = `vector(${this.dimensions})`;
    if (rows[0]?.type !== expected) {
      throw new Error(
        `chunks.embedding is ${rows[0]?.type} but EMBEDDING_DIMENSIONS needs ${expected}. ` +
          'Changing the embedding model needs a fresh database or a migration that re-embeds every chunk.',
      );
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async createDocument(
    doc: Omit<DocumentRecord, 'createdAt' | 'updatedAt'>,
    pages: PageText[],
  ): Promise<DocumentRecord> {
    const { rows } = await this.pool.query<DocumentRow>(
      `INSERT INTO documents (id, bot_id, filename, mime_type, size_bytes, status, error, page_count, chunk_count, pages)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        doc.id,
        doc.botId,
        doc.filename,
        doc.mimeType,
        doc.sizeBytes,
        doc.status,
        doc.error,
        doc.pageCount,
        doc.chunkCount,
        JSON.stringify(pages),
      ],
    );
    return toDocument(rows[0]);
  }

  async updateDocument(
    botId: string,
    id: string,
    patch: Partial<Pick<DocumentRecord, 'status' | 'error' | 'pageCount' | 'chunkCount'>>,
  ): Promise<void> {
    const columns: Record<string, string> = {
      status: 'status',
      error: 'error',
      pageCount: 'page_count',
      chunkCount: 'chunk_count',
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, column] of Object.entries(columns)) {
      if (key in patch) {
        values.push(patch[key as keyof typeof patch]);
        sets.push(`${column} = $${values.length}`);
      }
    }
    if (sets.length === 0) return;
    values.push(botId, id);
    await this.pool.query(
      `UPDATE documents SET ${sets.join(', ')}, updated_at = now()
       WHERE bot_id = $${values.length - 1} AND id = $${values.length}`,
      values,
    );
  }

  async getDocument(botId: string, id: string): Promise<DocumentRecord | null> {
    const { rows } = await this.pool.query<DocumentRow>(
      'SELECT * FROM documents WHERE bot_id = $1 AND id = $2',
      [botId, id],
    );
    return rows[0] ? toDocument(rows[0]) : null;
  }

  async listDocuments(botId: string): Promise<DocumentRecord[]> {
    const { rows } = await this.pool.query<DocumentRow>(
      `SELECT id, bot_id, filename, mime_type, size_bytes, status, error, page_count, chunk_count, created_at, updated_at
       FROM documents WHERE bot_id = $1 ORDER BY created_at DESC`,
      [botId],
    );
    return rows.map(toDocument);
  }

  async getPages(botId: string, documentId: string): Promise<PageText[]> {
    const { rows } = await this.pool.query<{ pages: PageText[] }>(
      'SELECT pages FROM documents WHERE bot_id = $1 AND id = $2',
      [botId, documentId],
    );
    return rows[0]?.pages ?? [];
  }

  async setPages(botId: string, documentId: string, pages: PageText[]): Promise<void> {
    await this.pool.query('UPDATE documents SET pages = $3, updated_at = now() WHERE bot_id = $1 AND id = $2', [
      botId,
      documentId,
      JSON.stringify(pages),
    ]);
  }

  async deleteDocument(botId: string, id: string): Promise<boolean> {
    const result = await this.pool.query('DELETE FROM documents WHERE bot_id = $1 AND id = $2', [botId, id]);
    return (result.rowCount ?? 0) > 0;
  }

  async replaceChunks(botId: string, documentId: string, chunks: NewChunk[]): Promise<void> {
    await this.transaction(async (client) => {
      await client.query('DELETE FROM chunks WHERE bot_id = $1 AND document_id = $2', [botId, documentId]);
      // Insert in batches with one statement each: far fewer round trips than one INSERT per chunk.
      for (let start = 0; start < chunks.length; start += 100) {
        const batch = chunks.slice(start, start + 100);
        const values: unknown[] = [];
        const tuples = batch.map((chunk) => {
          values.push(botId, documentId, chunk.ordinal, chunk.page, chunk.text, toVector(chunk.embedding));
          const n = values.length;
          return `($${n - 5}, $${n - 4}, $${n - 3}, $${n - 2}, $${n - 1}, $${n}::vector)`;
        });
        await client.query(
          `INSERT INTO chunks (bot_id, document_id, ordinal, page, text, embedding) VALUES ${tuples.join(', ')}`,
          values,
        );
      }
    });
  }

  async vectorSearch(botId: string, embedding: number[], limit: number): Promise<ChunkHit[]> {
    const { rows } = await this.pool.query(
      `SELECT c.id::text AS chunk_id, c.document_id, d.filename, c.page, c.text,
              1 - (c.embedding <=> $2::vector) AS score
       FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE c.bot_id = $1 AND d.status = 'ready'
       ORDER BY c.embedding <=> $2::vector
       LIMIT $3`,
      [botId, toVector(embedding), limit],
    );
    return rows.map(this.toHit);
  }

  async keywordSearch(botId: string, query: string, limit: number): Promise<ChunkHit[]> {
    // Common words ("do", "you", "the") are removed first: the 'simple' text config
    // keeps them, and an OR query on them would match almost every passage.
    const words = tokenize(query);
    if (words.length === 0) return [];
    // The question is turned into lexemes by Postgres itself and joined with OR,
    // so user input can never break the query syntax and not every word has to match.
    const { rows } = await this.pool.query(
      `WITH q AS (
         SELECT to_tsquery('simple', string_agg(quote_literal(lexeme), ' | ')) AS query
         FROM unnest(tsvector_to_array(to_tsvector('simple', $2))) AS lexeme
       )
       SELECT c.id::text AS chunk_id, c.document_id, d.filename, c.page, c.text,
              ts_rank_cd(c.tsv, q.query) AS score
       FROM chunks c JOIN documents d ON d.id = c.document_id, q
       WHERE c.bot_id = $1 AND d.status = 'ready' AND q.query IS NOT NULL AND c.tsv @@ q.query
       ORDER BY score DESC
       LIMIT $3`,
      [botId, words.join(' '), limit],
    );
    return rows.map(this.toHit);
  }

  async saveTurn(turn: ConversationTurn): Promise<void> {
    await this.transaction(async (client) => {
      await client.query(
        'INSERT INTO conversations (id, bot_id) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
        [turn.conversationId, turn.botId],
      );
      await client.query(
        `INSERT INTO messages (bot_id, conversation_id, turn_id, question, answer, source_chunk_ids, sources, found, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          turn.botId,
          turn.conversationId,
          turn.id,
          turn.question,
          turn.answer,
          turn.sourceChunkIds,
          JSON.stringify(turn.sources),
          turn.found,
          turn.source,
        ],
      );
    });
  }

  async listUnanswered(botId: string, since: Date, limit: number): Promise<UnansweredQuestion[]> {
    // Grouped the same way as questionKey() in the memory store: case, spacing and the final "?" ignored.
    const { rows } = await this.pool.query<{ question: string; count: string; last_asked_at: Date }>(
      `SELECT (array_agg(question ORDER BY created_at DESC))[1] AS question,
              count(*) AS count, max(created_at) AS last_asked_at
       FROM messages
       WHERE bot_id = $1 AND NOT found AND created_at >= $2
       GROUP BY btrim(regexp_replace(regexp_replace(lower(question), '\\s+', ' ', 'g'), '[?.![:space:]]+$', ''))
       ORDER BY count(*) DESC, max(created_at) DESC
       LIMIT $3`,
      [botId, since, limit],
    );
    return rows.map((row) => ({ question: row.question, count: Number(row.count), lastAskedAt: row.last_asked_at }));
  }

  async listConversations(
    botId: string,
    query: ConversationQuery,
  ): Promise<{ items: ConversationSummary[]; total: number }> {
    const values: unknown[] = [botId];
    const having: string[] = [];
    if (query.source) {
      values.push(query.source);
      having.push(`(array_agg(source ORDER BY created_at))[1] = $${values.length}`);
    }
    if (query.unansweredOnly) having.push('count(*) FILTER (WHERE NOT found) > 0');
    if (query.since) {
      values.push(query.since);
      having.push(`max(created_at) >= $${values.length}`);
    }
    // Every word must appear somewhere in the conversation's questions or answers.
    for (const word of (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8)) {
      values.push(`%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      having.push(`bool_or(lower(question || ' ' || answer) LIKE $${values.length})`);
    }
    const filtered = `
      SELECT conversation_id AS id, min(created_at) AS started_at, max(created_at) AS last_at,
             count(*) AS turn_count, count(*) FILTER (WHERE NOT found) AS unanswered_count,
             (array_agg(question ORDER BY created_at))[1] AS first_question,
             (array_agg(source ORDER BY created_at))[1] AS source,
             count(*) FILTER (WHERE feedback = 'down') AS not_helpful_count,
             bool_or(handoff IS NOT NULL) AS handoff
      FROM messages WHERE bot_id = $1
      GROUP BY conversation_id
      ${having.length ? `HAVING ${having.join(' AND ')}` : ''}`;
    values.push(query.limit, query.offset);
    const { rows } = await this.pool.query<{
      id: string;
      started_at: Date;
      last_at: Date;
      turn_count: string;
      unanswered_count: string;
      first_question: string;
      source: TurnSource;
      not_helpful_count: string;
      handoff: boolean;
      total: string;
    }>(
      `SELECT f.*, count(*) OVER () AS total FROM (${filtered}) f
       ORDER BY f.last_at DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    let total = rows[0] ? Number(rows[0].total) : 0;
    if (rows.length === 0 && query.offset > 0) {
      // Past the last page: still report how many there are.
      const count = await this.pool.query<{ total: string }>(
        `SELECT count(*) AS total FROM (${filtered}) f`,
        values.slice(0, -2),
      );
      total = Number(count.rows[0]?.total ?? 0);
    }
    return {
      total,
      items: rows.map((row) => ({
        id: row.id,
        startedAt: row.started_at,
        lastAt: row.last_at,
        turnCount: Number(row.turn_count),
        unansweredCount: Number(row.unanswered_count),
        firstQuestion: row.first_question,
        source: row.source,
        notHelpfulCount: Number(row.not_helpful_count),
        handoff: row.handoff,
      })),
    };
  }

  async getConversation(botId: string, id: string): Promise<ConversationMessage[] | null> {
    const { rows } = await this.pool.query<{
      id: string;
      turn_id: string | null;
      question: string;
      answer: string;
      found: boolean;
      source_count: number;
      sources: ConversationMessage['sources'];
      created_at: Date;
      source: TurnSource;
      feedback: Feedback | null;
      handoff: (Omit<Handoff, 'at'> & { at: string }) | null;
    }>(
      `SELECT id::text, turn_id::text, question, answer, found, cardinality(source_chunk_ids) AS source_count,
              sources, created_at, source, feedback, handoff
       FROM messages WHERE bot_id = $1 AND conversation_id = $2 ORDER BY created_at, id`,
      [botId, id],
    );
    if (rows.length === 0) return null;
    return rows.map((row) => ({
      id: row.turn_id ?? row.id,
      question: row.question,
      answer: row.answer,
      found: row.found,
      sourceCount: Number(row.source_count),
      sources: row.sources ?? [],
      askedAt: row.created_at,
      source: row.source,
      feedback: row.feedback,
      handoff: row.handoff ? { ...row.handoff, at: new Date(row.handoff.at) } : null,
    }));
  }

  async deleteConversations(botId: string, ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    // Messages go with their conversation (ON DELETE CASCADE).
    const result = await this.pool.query('DELETE FROM conversations WHERE bot_id = $1 AND id = ANY($2::uuid[])', [
      botId,
      ids,
    ]);
    return result.rowCount ?? 0;
  }

  async setFeedback(botId: string, conversationId: string, turnId: string, feedback: Feedback | null): Promise<boolean> {
    const result = await this.pool.query(
      'UPDATE messages SET feedback = $4 WHERE bot_id = $1 AND conversation_id = $2 AND turn_id = $3',
      [botId, conversationId, turnId, feedback],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async setHandoff(botId: string, conversationId: string, turnId: string, handoff: Handoff): Promise<boolean> {
    const result = await this.pool.query(
      'UPDATE messages SET handoff = $4 WHERE bot_id = $1 AND conversation_id = $2 AND turn_id = $3',
      [botId, conversationId, turnId, JSON.stringify(handoff)],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listPassages(botId: string, documentId: string): Promise<Passage[]> {
    const { rows } = await this.pool.query<Passage>(
      'SELECT id::text AS id, ordinal, page, text FROM chunks WHERE bot_id = $1 AND document_id = $2 ORDER BY ordinal',
      [botId, documentId],
    );
    return rows;
  }

  async listAccounts(botId: string): Promise<Account[]> {
    const { rows } = await this.pool.query<AccountRow>(
      'SELECT * FROM accounts WHERE bot_id = $1 ORDER BY created_at',
      [botId],
    );
    return rows.map(toAccount);
  }

  async getAccount(botId: string, id: string): Promise<Account | null> {
    const { rows } = await this.pool.query<AccountRow>('SELECT * FROM accounts WHERE bot_id = $1 AND id = $2', [
      botId,
      id,
    ]);
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async getAccountByEmail(botId: string, email: string): Promise<Account | null> {
    const { rows } = await this.pool.query<AccountRow>(
      'SELECT * FROM accounts WHERE bot_id = $1 AND lower(email) = lower($2)',
      [botId, email.trim()],
    );
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async getAccountByInvite(botId: string, inviteTokenHash: string): Promise<Account | null> {
    const { rows } = await this.pool.query<AccountRow>(
      'SELECT * FROM accounts WHERE bot_id = $1 AND invite_token_hash = $2',
      [botId, inviteTokenHash],
    );
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async createAccount(account: Account): Promise<Account> {
    const { rows } = await this.pool.query<AccountRow>(
      `INSERT INTO accounts (id, bot_id, email, name, role, password_hash, failed_sign_ins, locked_until,
                             invite_token_hash, invite_expires_at, created_at, last_sign_in_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [
        account.id,
        account.botId,
        account.email,
        account.name,
        account.role,
        account.passwordHash,
        account.failedSignIns,
        account.lockedUntil,
        account.inviteTokenHash,
        account.inviteExpiresAt,
        account.createdAt,
        account.lastSignInAt,
      ],
    );
    return toAccount(rows[0]);
  }

  async updateAccount(
    botId: string,
    id: string,
    patch: Partial<Omit<Account, 'id' | 'botId' | 'createdAt'>>,
  ): Promise<void> {
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, column] of Object.entries(ACCOUNT_COLUMNS)) {
      if (key in patch) {
        values.push(patch[key as keyof typeof patch]);
        sets.push(`${column} = $${values.length}`);
      }
    }
    if (sets.length === 0) return;
    values.push(botId, id);
    await this.pool.query(
      `UPDATE accounts SET ${sets.join(', ')} WHERE bot_id = $${values.length - 1} AND id = $${values.length}`,
      values,
    );
  }

  async deleteAccount(botId: string, id: string): Promise<boolean> {
    const result = await this.pool.query('DELETE FROM accounts WHERE bot_id = $1 AND id = $2', [botId, id]);
    return (result.rowCount ?? 0) > 0;
  }

  async createSession(session: Session): Promise<void> {
    await this.pool.query(
      'INSERT INTO sessions (token_hash, account_id, bot_id, expires_at) VALUES ($1, $2, $3, $4)',
      [session.tokenHash, session.accountId, session.botId, session.expiresAt],
    );
  }

  async getSession(tokenHash: string): Promise<Session | null> {
    const { rows } = await this.pool.query<{ token_hash: string; account_id: string; bot_id: string; expires_at: Date }>(
      'SELECT * FROM sessions WHERE token_hash = $1 AND expires_at > now()',
      [tokenHash],
    );
    const row = rows[0];
    return row ? { tokenHash: row.token_hash, accountId: row.account_id, botId: row.bot_id, expiresAt: row.expires_at } : null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }

  async deleteSessionsFor(accountId: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE account_id = $1', [accountId]);
  }

  async getSettings(botId: string): Promise<BotSettings | null> {
    const { rows } = await this.pool.query<{ settings: BotSettings }>('SELECT settings FROM bots WHERE id = $1', [
      botId,
    ]);
    return rows[0]?.settings ?? null;
  }

  async saveSettings(botId: string, settings: BotSettings): Promise<void> {
    await this.pool.query(
      `INSERT INTO bots (id, settings) VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = now()`,
      [botId, JSON.stringify(settings)],
    );
  }

  private toHit = (row: {
    chunk_id: string;
    document_id: string;
    filename: string;
    page: number;
    text: string;
    score: string | number;
  }): ChunkHit => ({
    chunkId: row.chunk_id,
    documentId: row.document_id,
    filename: row.filename,
    page: row.page,
    text: row.text,
    score: Number(row.score),
  });

  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

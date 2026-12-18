import { randomUUID } from 'node:crypto';
import { cosineSimilarity, tokenize } from '../common/text';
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
  UnansweredQuestion,
} from './types';

type StoredTurn = ConversationTurn & { askedAt: Date; feedback: Feedback | null; handoff: Handoff | null };

interface StoredChunk extends NewChunk {
  id: string;
  botId: string;
  documentId: string;
  terms: Map<string, number>;
  length: number;
}

/**
 * In-memory store for local demos and tests. Keyword search is a small BM25,
 * which behaves close enough to Postgres full-text ranking for testing fusion.
 */
export class MemoryStore implements Store {
  private readonly documents = new Map<string, DocumentRecord>();
  private readonly pages = new Map<string, PageText[]>();
  private chunks: StoredChunk[] = [];
  private turns: StoredTurn[] = [];
  private readonly accounts = new Map<string, Account>();
  private readonly sessions = new Map<string, Session>();
  private readonly settings = new Map<string, BotSettings>();

  async init(): Promise<void> {}
  async close(): Promise<void> {}

  async createDocument(
    doc: Omit<DocumentRecord, 'createdAt' | 'updatedAt'>,
    pages: PageText[],
  ): Promise<DocumentRecord> {
    const now = new Date();
    const record: DocumentRecord = { ...doc, createdAt: now, updatedAt: now };
    this.documents.set(doc.id, record);
    this.pages.set(doc.id, pages);
    return { ...record };
  }

  async updateDocument(
    botId: string,
    id: string,
    patch: Partial<Pick<DocumentRecord, 'status' | 'error' | 'pageCount' | 'chunkCount'>>,
  ): Promise<void> {
    const doc = this.documents.get(id);
    if (!doc || doc.botId !== botId) return;
    Object.assign(doc, patch, { updatedAt: new Date() });
  }

  async getDocument(botId: string, id: string): Promise<DocumentRecord | null> {
    const doc = this.documents.get(id);
    return doc && doc.botId === botId ? { ...doc } : null;
  }

  async listDocuments(botId: string): Promise<DocumentRecord[]> {
    return [...this.documents.values()]
      .filter((doc) => doc.botId === botId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((doc) => ({ ...doc }));
  }

  async getPages(botId: string, documentId: string): Promise<PageText[]> {
    const doc = this.documents.get(documentId);
    return doc && doc.botId === botId ? [...(this.pages.get(documentId) ?? [])] : [];
  }

  async setPages(botId: string, documentId: string, pages: PageText[]): Promise<void> {
    const doc = this.documents.get(documentId);
    if (doc && doc.botId === botId) this.pages.set(documentId, pages);
  }

  async deleteDocument(botId: string, id: string): Promise<boolean> {
    const doc = this.documents.get(id);
    if (!doc || doc.botId !== botId) return false;
    this.documents.delete(id);
    this.pages.delete(id);
    this.chunks = this.chunks.filter((chunk) => chunk.documentId !== id);
    return true;
  }

  async replaceChunks(botId: string, documentId: string, chunks: NewChunk[]): Promise<void> {
    this.chunks = this.chunks.filter((chunk) => chunk.documentId !== documentId);
    for (const chunk of chunks) {
      const words = tokenize(chunk.text);
      const terms = new Map<string, number>();
      for (const word of words) terms.set(word, (terms.get(word) ?? 0) + 1);
      this.chunks.push({ ...chunk, id: randomUUID(), botId, documentId, terms, length: words.length });
    }
  }

  async vectorSearch(botId: string, embedding: number[], limit: number): Promise<ChunkHit[]> {
    return this.readyChunks(botId)
      .map((chunk) => this.hit(chunk, cosineSimilarity(embedding, chunk.embedding)))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  async keywordSearch(botId: string, query: string, limit: number): Promise<ChunkHit[]> {
    const queryTerms = [...new Set(tokenize(query))];
    const pool = this.readyChunks(botId);
    if (queryTerms.length === 0 || pool.length === 0) return [];

    const averageLength = pool.reduce((sum, chunk) => sum + chunk.length, 0) / pool.length || 1;
    const k1 = 1.2;
    const b = 0.75;
    const idf = new Map(
      queryTerms.map((term) => {
        const withTerm = pool.filter((chunk) => chunk.terms.has(term)).length;
        return [term, Math.log(1 + (pool.length - withTerm + 0.5) / (withTerm + 0.5))];
      }),
    );

    return pool
      .map((chunk) => {
        let score = 0;
        for (const term of queryTerms) {
          const tf = chunk.terms.get(term) ?? 0;
          if (tf === 0) continue;
          score += (idf.get(term) ?? 0) * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * chunk.length) / averageLength)));
        }
        return this.hit(chunk, score);
      })
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  async saveTurn(turn: ConversationTurn): Promise<void> {
    // Two turns in one millisecond must still sort in the order they were asked.
    const last = this.turns[this.turns.length - 1]?.askedAt.getTime() ?? 0;
    this.turns.push({ ...turn, askedAt: new Date(Math.max(Date.now(), last + 1)), feedback: null, handoff: null });
  }

  async listUnanswered(botId: string, since: Date, limit: number): Promise<UnansweredQuestion[]> {
    const groups = new Map<string, UnansweredQuestion>();
    // Newest first, so each group keeps the latest wording and time.
    for (const turn of [...this.turns].reverse()) {
      if (turn.botId !== botId || turn.found || turn.askedAt < since) continue;
      const key = questionKey(turn.question);
      const group = groups.get(key);
      if (group) group.count++;
      else groups.set(key, { question: turn.question, count: 1, lastAskedAt: turn.askedAt });
    }
    return [...groups.values()]
      .sort((a, b) => b.count - a.count || b.lastAskedAt.getTime() - a.lastAskedAt.getTime())
      .slice(0, limit);
  }

  async listConversations(
    botId: string,
    query: ConversationQuery,
  ): Promise<{ items: ConversationSummary[]; total: number }> {
    const byId = new Map<string, { summary: ConversationSummary; text: string }>();
    for (const turn of this.turns) {
      if (turn.botId !== botId) continue;
      const entry = byId.get(turn.conversationId);
      if (!entry) {
        byId.set(turn.conversationId, {
          summary: {
            id: turn.conversationId,
            startedAt: turn.askedAt,
            lastAt: turn.askedAt,
            turnCount: 1,
            unansweredCount: turn.found ? 0 : 1,
            firstQuestion: turn.question,
            source: turn.source,
            notHelpfulCount: turn.feedback === 'down' ? 1 : 0,
            handoff: !!turn.handoff,
          },
          text: `${turn.question} ${turn.answer}`.toLowerCase(),
        });
      } else {
        const { summary } = entry;
        summary.lastAt = turn.askedAt;
        summary.turnCount++;
        if (!turn.found) summary.unansweredCount++;
        if (turn.feedback === 'down') summary.notHelpfulCount++;
        if (turn.handoff) summary.handoff = true;
        entry.text += ` ${turn.question} ${turn.answer}`.toLowerCase();
      }
    }
    const words = (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const matches = [...byId.values()]
      .filter(({ summary, text }) => {
        if (query.source && summary.source !== query.source) return false;
        if (query.unansweredOnly && summary.unansweredCount === 0) return false;
        if (query.since && summary.lastAt < query.since) return false;
        return words.every((word) => text.includes(word));
      })
      .map(({ summary }) => summary)
      .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
    return { items: matches.slice(query.offset, query.offset + query.limit), total: matches.length };
  }

  async getConversation(botId: string, id: string): Promise<ConversationMessage[] | null> {
    const turns = this.turns.filter((turn) => turn.botId === botId && turn.conversationId === id);
    if (turns.length === 0) return null;
    return turns.map((turn) => ({
      id: turn.id,
      question: turn.question,
      answer: turn.answer,
      found: turn.found,
      sourceCount: turn.sourceChunkIds.length,
      sources: structuredClone(turn.sources),
      askedAt: turn.askedAt,
      source: turn.source,
      feedback: turn.feedback,
      handoff: turn.handoff ? { ...turn.handoff } : null,
    }));
  }

  async deleteConversations(botId: string, ids: string[]): Promise<number> {
    const remove = new Set(ids);
    const removed = new Set(
      this.turns.filter((t) => t.botId === botId && remove.has(t.conversationId)).map((t) => t.conversationId),
    );
    this.turns = this.turns.filter((t) => !(t.botId === botId && remove.has(t.conversationId)));
    return removed.size;
  }

  async setFeedback(botId: string, conversationId: string, turnId: string, feedback: Feedback | null): Promise<boolean> {
    const turn = this.findTurn(botId, conversationId, turnId);
    if (!turn) return false;
    turn.feedback = feedback;
    return true;
  }

  async setHandoff(botId: string, conversationId: string, turnId: string, handoff: Handoff): Promise<boolean> {
    const turn = this.findTurn(botId, conversationId, turnId);
    if (!turn) return false;
    turn.handoff = { ...handoff };
    return true;
  }

  async listPassages(botId: string, documentId: string): Promise<Passage[]> {
    return this.chunks
      .filter((chunk) => chunk.botId === botId && chunk.documentId === documentId)
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((chunk) => ({ id: chunk.id, ordinal: chunk.ordinal, page: chunk.page, text: chunk.text }));
  }

  async listAccounts(botId: string): Promise<Account[]> {
    return [...this.accounts.values()]
      .filter((a) => a.botId === botId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((a) => ({ ...a }));
  }

  async getAccount(botId: string, id: string): Promise<Account | null> {
    const account = this.accounts.get(id);
    return account && account.botId === botId ? { ...account } : null;
  }

  async getAccountByEmail(botId: string, email: string): Promise<Account | null> {
    const wanted = email.trim().toLowerCase();
    const account = [...this.accounts.values()].find((a) => a.botId === botId && a.email.toLowerCase() === wanted);
    return account ? { ...account } : null;
  }

  async getAccountByInvite(botId: string, inviteTokenHash: string): Promise<Account | null> {
    const account = [...this.accounts.values()].find(
      (a) => a.botId === botId && a.inviteTokenHash === inviteTokenHash,
    );
    return account ? { ...account } : null;
  }

  async createAccount(account: Account): Promise<Account> {
    this.accounts.set(account.id, { ...account });
    return { ...account };
  }

  async updateAccount(
    botId: string,
    id: string,
    patch: Partial<Omit<Account, 'id' | 'botId' | 'createdAt'>>,
  ): Promise<void> {
    const account = this.accounts.get(id);
    if (account && account.botId === botId) Object.assign(account, patch);
  }

  async deleteAccount(botId: string, id: string): Promise<boolean> {
    const account = this.accounts.get(id);
    if (!account || account.botId !== botId) return false;
    this.accounts.delete(id);
    await this.deleteSessionsFor(id);
    return true;
  }

  async createSession(session: Session): Promise<void> {
    this.sessions.set(session.tokenHash, { ...session });
  }

  async getSession(tokenHash: string): Promise<Session | null> {
    const session = this.sessions.get(tokenHash);
    if (!session) return null;
    if (session.expiresAt.getTime() <= Date.now()) {
      this.sessions.delete(tokenHash);
      return null;
    }
    return { ...session };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash);
  }

  async deleteSessionsFor(accountId: string): Promise<void> {
    for (const [hash, session] of this.sessions) if (session.accountId === accountId) this.sessions.delete(hash);
  }

  async getSettings(botId: string): Promise<BotSettings | null> {
    const settings = this.settings.get(botId);
    return settings ? structuredClone(settings) : null;
  }

  async saveSettings(botId: string, settings: BotSettings): Promise<void> {
    this.settings.set(botId, structuredClone(settings));
  }

  private findTurn(botId: string, conversationId: string, turnId: string): StoredTurn | undefined {
    return this.turns.find((t) => t.botId === botId && t.conversationId === conversationId && t.id === turnId);
  }

  /** Only chunks of documents that finished indexing are searchable. */
  private readyChunks(botId: string): StoredChunk[] {
    return this.chunks.filter(
      (chunk) => chunk.botId === botId && this.documents.get(chunk.documentId)?.status === 'ready',
    );
  }

  private hit(chunk: StoredChunk, score: number): ChunkHit {
    return {
      chunkId: chunk.id,
      documentId: chunk.documentId,
      filename: this.documents.get(chunk.documentId)?.filename ?? 'unknown',
      page: chunk.page,
      text: chunk.text,
      score,
    };
  }
}

/** "Do you deliver to Sylhet? " and "do you deliver to sylhet?" count as one question. */
export function questionKey(question: string): string {
  return question.toLowerCase().replace(/\s+/g, ' ').replace(/[?.!\s]+$/, '').trim();
}

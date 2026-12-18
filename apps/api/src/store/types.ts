export type DocumentStatus = 'queued' | 'processing' | 'ready' | 'failed';

export interface DocumentRecord {
  id: string;
  botId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: DocumentStatus;
  error: string | null;
  pageCount: number;
  chunkCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PageText {
  page: number;
  text: string;
}

export interface NewChunk {
  ordinal: number;
  page: number;
  text: string;
  embedding: number[];
}

/** One passage that came back from a search, with enough context to cite it. */
export interface ChunkHit {
  chunkId: string;
  documentId: string;
  filename: string;
  page: number;
  text: string;
  /** Cosine similarity for vector hits, rank score for keyword hits. */
  score: number;
}

/** Where a question came from: the console's chat test, or a visitor using the widget. */
export type TurnSource = 'test' | 'visitor';
export type Feedback = 'up' | 'down';

/** A cited passage as it was when the answer was given, so old transcripts keep working after a re-index. */
export interface SourceRef {
  n: number;
  documentId: string;
  filename: string;
  page: number;
  text: string;
}

/** A visitor asked for a person: where to reply, and what they wrote. */
export interface Handoff {
  email: string;
  note: string;
  at: Date;
}

export interface ConversationTurn {
  /** Set by the chat service, so the widget can send feedback for this answer. */
  id: string;
  botId: string;
  conversationId: string;
  question: string;
  answer: string;
  sourceChunkIds: string[];
  /** The cited passages, numbered as in the answer. */
  sources: SourceRef[];
  found: boolean;
  source: TurnSource;
}

/** One passage of a document, for the document viewer. */
export interface Passage {
  /** The same id search results carry as chunkId, so a citation can open its passage. */
  id: string;
  ordinal: number;
  page: number;
  text: string;
}

/** Filters for the conversation log. Every field is optional except paging. */
export interface ConversationQuery {
  /** Words that must appear in a question or answer of the conversation. */
  q?: string;
  source?: TurnSource;
  unansweredOnly?: boolean;
  /** Only conversations with a question at or after this time. */
  since?: Date;
  offset: number;
  limit: number;
}

export type Role = 'owner' | 'editor' | 'viewer';

/** A person who can sign in to the console. Passwords are stored as scrypt hashes only. */
export interface Account {
  id: string;
  botId: string;
  email: string;
  name: string;
  role: Role;
  /** Null until the person opens their invite link and sets a password. */
  passwordHash: string | null;
  failedSignIns: number;
  lockedUntil: Date | null;
  /** SHA-256 of the one-time invite or reset link token. */
  inviteTokenHash: string | null;
  inviteExpiresAt: Date | null;
  createdAt: Date;
  lastSignInAt: Date | null;
}

export interface Session {
  /** SHA-256 of the token the browser holds; the token itself is never stored. */
  tokenHash: string;
  accountId: string;
  botId: string;
  expiresAt: Date;
}

/** Questions the bot could not answer, grouped by wording, newest first. */
export interface UnansweredQuestion {
  question: string;
  count: number;
  lastAskedAt: Date;
}

export interface ConversationSummary {
  id: string;
  startedAt: Date;
  lastAt: Date;
  turnCount: number;
  unansweredCount: number;
  firstQuestion: string;
  source: TurnSource;
  /** Answers marked "not helpful" by the visitor. */
  notHelpfulCount: number;
  /** True when the visitor asked for a person. */
  handoff: boolean;
}

export interface ConversationMessage {
  id: string;
  question: string;
  answer: string;
  found: boolean;
  sourceCount: number;
  sources: SourceRef[];
  askedAt: Date;
  source: TurnSource;
  feedback: Feedback | null;
  handoff: Handoff | null;
}

export type BotTone = 'friendly' | 'formal' | 'detailed';
export type NotFoundStyle = 'say-so' | 'say-so-with-email';

/** What the owner sets on the Branding and embed page. */
export interface BotSettings {
  name: string;
  accentColor: string;
  welcomeMessage: string;
  suggestedQuestions: string[];
  tone: BotTone;
  notFound: NotFoundStyle;
  supportEmail: string;
  extraInstruction: string;
  /** Websites (host names) allowed to show the widget. */
  allowedDomains: string[];
}

/**
 * Everything the app needs from storage. Two implementations:
 * MemoryStore (no setup, data lost on restart) and PgStore (Postgres + pgvector).
 * Every method is scoped by botId, so one deployment can serve many clients later.
 */
export interface Store {
  init(): Promise<void>;
  close(): Promise<void>;

  createDocument(doc: Omit<DocumentRecord, 'createdAt' | 'updatedAt'>, pages: PageText[]): Promise<DocumentRecord>;
  updateDocument(
    botId: string,
    id: string,
    patch: Partial<Pick<DocumentRecord, 'status' | 'error' | 'pageCount' | 'chunkCount'>>,
  ): Promise<void>;
  getDocument(botId: string, id: string): Promise<DocumentRecord | null>;
  listDocuments(botId: string): Promise<DocumentRecord[]>;
  getPages(botId: string, documentId: string): Promise<PageText[]>;
  setPages(botId: string, documentId: string, pages: PageText[]): Promise<void>;
  deleteDocument(botId: string, id: string): Promise<boolean>;

  /** Replaces all chunks of a document in one step, so a re-index never leaves half the old chunks. */
  replaceChunks(botId: string, documentId: string, chunks: NewChunk[]): Promise<void>;
  vectorSearch(botId: string, embedding: number[], limit: number): Promise<ChunkHit[]>;
  keywordSearch(botId: string, query: string, limit: number): Promise<ChunkHit[]>;

  saveTurn(turn: ConversationTurn): Promise<void>;
  /** Unanswered questions asked since `since`, grouped by wording (case and spacing ignored). */
  listUnanswered(botId: string, since: Date, limit: number): Promise<UnansweredQuestion[]>;
  /** Newest first; total counts every match, for "1 to 20 of 48". */
  listConversations(botId: string, query: ConversationQuery): Promise<{ items: ConversationSummary[]; total: number }>;
  /** Null when the conversation does not exist for this bot. */
  getConversation(botId: string, id: string): Promise<ConversationMessage[] | null>;
  /** Removes whole conversations; returns how many were removed. */
  deleteConversations(botId: string, ids: string[]): Promise<number>;
  /** False when the answer does not exist in that conversation. */
  setFeedback(botId: string, conversationId: string, turnId: string, feedback: Feedback | null): Promise<boolean>;
  setHandoff(botId: string, conversationId: string, turnId: string, handoff: Handoff): Promise<boolean>;

  /** The passages of one document in reading order, for the document viewer. */
  listPassages(botId: string, documentId: string): Promise<Passage[]>;

  listAccounts(botId: string): Promise<Account[]>;
  getAccount(botId: string, id: string): Promise<Account | null>;
  /** Emails are matched without case. */
  getAccountByEmail(botId: string, email: string): Promise<Account | null>;
  getAccountByInvite(botId: string, inviteTokenHash: string): Promise<Account | null>;
  createAccount(account: Account): Promise<Account>;
  updateAccount(
    botId: string,
    id: string,
    patch: Partial<Omit<Account, 'id' | 'botId' | 'createdAt'>>,
  ): Promise<void>;
  deleteAccount(botId: string, id: string): Promise<boolean>;

  createSession(session: Session): Promise<void>;
  /** Null when missing or expired. */
  getSession(tokenHash: string): Promise<Session | null>;
  deleteSession(tokenHash: string): Promise<void>;
  /** Signs a person out everywhere, after a role change, a reset or removal. */
  deleteSessionsFor(accountId: string): Promise<void>;

  /** Null until the owner saves settings for the first time. */
  getSettings(botId: string): Promise<BotSettings | null>;
  saveSettings(botId: string, settings: BotSettings): Promise<void>;
}

export const STORE = Symbol('STORE');

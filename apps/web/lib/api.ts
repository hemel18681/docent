import { parseSseChunk } from './sse';

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
const TOKEN_KEY = 'docent.adminToken';

export type DocumentStatus = 'queued' | 'processing' | 'ready' | 'failed';

export interface DocumentRecord {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: DocumentStatus;
  error: string | null;
  pageCount: number;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

/** One question the bot could not answer, with how often it was asked in the last 7 days. */
export interface UnansweredQuestion {
  question: string;
  count: number;
  lastAskedAt: string;
}

export type BotTone = 'friendly' | 'formal' | 'detailed';
export type NotFoundStyle = 'say-so' | 'say-so-with-email';

export interface BotSettings {
  name: string;
  accentColor: string;
  welcomeMessage: string;
  suggestedQuestions: string[];
  tone: BotTone;
  notFound: NotFoundStyle;
  supportEmail: string;
  extraInstruction: string;
  allowedDomains: string[];
}

/** The part of the settings the widget can read without a password. */
export type PublicBotSettings = Pick<
  BotSettings,
  'name' | 'accentColor' | 'welcomeMessage' | 'suggestedQuestions' | 'allowedDomains'
>;

/** Who asked: a visitor on the website, or someone on the team using Chat test. */
export type TurnSource = 'test' | 'visitor';
export type Feedback = 'up' | 'down';

export interface ConversationSummary {
  id: string;
  startedAt: string;
  lastAt: string;
  turnCount: number;
  unansweredCount: number;
  firstQuestion: string;
  source: TurnSource;
  notHelpfulCount: number;
  /** A visitor asked for a person and left an email to reply to. */
  handoff: boolean;
}

/** A source as it was when the answer was given, so old citations still open. */
export interface SourceRef {
  n: number;
  documentId: string;
  filename: string;
  page: number;
  text: string;
}

export interface ConversationMessage {
  id: string | null;
  question: string;
  answer: string;
  found: boolean;
  sourceCount: number;
  sources: SourceRef[];
  source: TurnSource;
  feedback: Feedback | null;
  handoff: { email: string; note: string; at: string } | null;
  askedAt: string;
}

export interface ConversationFilters {
  q?: string;
  source?: TurnSource;
  unansweredOnly?: boolean;
  days?: number;
  offset?: number;
  limit?: number;
}

export type Role = 'owner' | 'editor' | 'viewer';

export interface Account {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: 'active' | 'invited' | 'locked';
  lockedUntil: string | null;
  inviteExpiresAt: string | null;
  lastSignInAt: string | null;
  createdAt: string;
}

/** Who is signed in. With no ADMIN_TOKEN set (open mode) everyone is an owner. */
export interface Me {
  id: string | null;
  email: string;
  name: string;
  role: Role;
}

export interface Passage {
  /** Matches a chat source's chunkId. */
  id: string;
  ordinal: number;
  page: number;
  text: string;
}

export interface RejectedFile {
  filename: string;
  message: string;
  duplicateOf?: string;
}

export interface ChatSource {
  n: number;
  chunkId: string;
  documentId: string;
  filename: string;
  page: number;
  text: string;
  /** Which search found the passage: by meaning, by exact words, or both. */
  foundBy?: ('vector' | 'keyword')[];
}

export interface HistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The whole error body: per-field messages, tries left, lock time, a duplicate's id. */
    readonly body: Record<string, any> = {},
  ) {
    super(message);
  }

  /** Plain-words problems keyed by form field, when the API sent them. */
  get fields(): Record<string, string> {
    return (this.body.fields as Record<string, string>) ?? {};
  }
}

/**
 * The sign-in session token is kept in this browser only (localStorage). Each person
 * signs in with their own email and password; the token stops working when they sign
 * out, when the owner changes their role or removes them, or after a week.
 */
export const adminToken = {
  get: () => (typeof window === 'undefined' ? '' : (window.localStorage.getItem(TOKEN_KEY) ?? '')),
  set: (value: string) => window.localStorage.setItem(TOKEN_KEY, value.trim()),
  clear: () => window.localStorage.removeItem(TOKEN_KEY),
};

/** The sign-in page address that brings the person back to `next` afterwards. */
export function signInPath(next: string): string {
  const safe = next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/sign-in') ? next : '/';
  return safe === '/' ? '/sign-in' : `/sign-in?next=${encodeURIComponent(safe)}`;
}

/** Sends the browser to sign-in, keeping the page it was on. */
export function goToSignIn(): void {
  window.location.assign(signInPath(window.location.pathname + window.location.search));
}

async function adminFetch(
  path: string,
  init: RequestInit = {},
  options: { token?: string; redirectOn401?: boolean } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = options.token ?? adminToken.get();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(`Can't reach the API at ${API_URL}. Is it running?`, 0);
  }
  if (!response.ok) {
    const error = await errorFrom(response, `Request failed (HTTP ${response.status})`);
    if (response.status === 401 && options.redirectOn401 !== false && typeof window !== 'undefined') {
      adminToken.clear();
      goToSignIn();
    }
    throw error;
  }
  return response;
}

async function errorFrom(response: Response, fallback: string): Promise<ApiError> {
  let body: Record<string, any> = {};
  try {
    body = await response.json();
  } catch {
    // Keep the generic message.
  }
  const message = Array.isArray(body.message) ? body.message.join(' ') : (body.message ?? fallback);
  return new ApiError(message, response.status, body);
}

async function jsonFetch(path: string, method: string, body?: unknown, options = {}): Promise<Response> {
  return adminFetch(
    path,
    { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
    options,
  );
}

export interface SessionCheck {
  ok: boolean;
  open: boolean;
  account: Me;
}

/** Checks a token with the API without leaving the page. */
export async function checkPassword(token: string): Promise<SessionCheck> {
  return (await adminFetch('/api/auth/check', {}, { token, redirectOn401: false })).json();
}

/** Checks the saved session; sends the browser to sign-in when it is missing or ended. */
export async function checkSession(): Promise<SessionCheck> {
  return (await adminFetch('/api/auth/check')).json();
}

/** Signs in with email and password and keeps the session token in this browser. */
export async function signIn(email: string, password: string): Promise<Account> {
  const response = await jsonFetch('/api/auth/sign-in', 'POST', { email, password }, { token: '', redirectOn401: false });
  const { token, account } = await response.json();
  adminToken.set(token);
  return account;
}

/** Ends the session on the server too, so a copied token stops working. */
export async function signOut(): Promise<void> {
  try {
    if (adminToken.get()) await adminFetch('/api/auth/sign-out', { method: 'POST' }, { redirectOn401: false });
  } catch {
    // Signed out here either way.
  } finally {
    adminToken.clear();
  }
}

export async function changePassword(current: string, next: string): Promise<void> {
  await jsonFetch('/api/auth/password', 'POST', { current, next }, { redirectOn401: false });
}

/** Who an invite or new-password link is for. */
export async function getInvite(token: string): Promise<{ email: string; name: string; role: Role }> {
  return (await adminFetch(`/api/auth/invite/${encodeURIComponent(token)}`, {}, { token: '', redirectOn401: false })).json();
}

/** Sets a password from an invite or reset link, and signs in. */
export async function acceptInvite(token: string, password: string): Promise<Account> {
  const response = await jsonFetch(`/api/auth/invite/${encodeURIComponent(token)}`, 'POST', { password }, {
    token: '',
    redirectOn401: false,
  });
  const body = await response.json();
  adminToken.set(body.token);
  return body.account;
}

export async function listTeam(): Promise<Account[]> {
  return (await (await adminFetch('/api/team')).json()).accounts;
}

export async function inviteTeamMember(input: { email: string; name: string; role: Role }) {
  return (await jsonFetch('/api/team', 'POST', input)).json() as Promise<{ account: Account; inviteToken: string }>;
}

export async function setTeamRole(id: string, role: Role): Promise<Account> {
  return (await jsonFetch(`/api/team/${id}`, 'PATCH', { role })).json();
}

export async function unlockTeamMember(id: string): Promise<Account> {
  return (await jsonFetch(`/api/team/${id}/unlock`, 'POST')).json();
}

export async function resetTeamMember(id: string) {
  return (await jsonFetch(`/api/team/${id}/reset`, 'POST')).json() as Promise<{ account: Account; inviteToken: string }>;
}

export async function removeTeamMember(id: string): Promise<void> {
  await adminFetch(`/api/team/${id}`, { method: 'DELETE' });
}

/** The address a new team member opens to set their password. */
export function inviteLink(token: string): string {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return `${origin}/invite/${encodeURIComponent(token)}`;
}

export async function getSettings(): Promise<BotSettings> {
  return (await adminFetch('/api/settings')).json();
}

export async function saveSettings(settings: BotSettings): Promise<BotSettings> {
  const response = await adminFetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  return response.json();
}

/** Public settings for the widget and the chat test. Needs no password. */
export async function getWidgetConfig(): Promise<PublicBotSettings> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/widget/config`);
  } catch {
    throw new ApiError(`Can't reach the API at ${API_URL}. Is it running?`, 0);
  }
  if (!response.ok) throw new ApiError(`Could not load the bot settings (HTTP ${response.status})`, response.status);
  return response.json();
}

/** The query string for the conversation filters; empty values are left out. */
export function conversationQuery(filters: ConversationFilters): string {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.source) params.set('source', filters.source);
  if (filters.unansweredOnly) params.set('unanswered', 'true');
  if (filters.days) params.set('days', String(filters.days));
  if (filters.offset) params.set('offset', String(filters.offset));
  if (filters.limit) params.set('limit', String(filters.limit));
  const text = params.toString();
  return text ? `?${text}` : '';
}

export async function listConversations(
  filters: ConversationFilters = {},
): Promise<{ conversations: ConversationSummary[]; total: number; offset: number; limit: number }> {
  return (await adminFetch(`/api/conversations${conversationQuery(filters)}`)).json();
}

export async function getConversation(id: string): Promise<ConversationMessage[]> {
  return (await (await adminFetch(`/api/conversations/${id}`)).json()).messages;
}

export async function deleteConversations(ids: string[]): Promise<number> {
  const response = await adminFetch('/api/conversations/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
    keepalive: true,
  });
  return (await response.json()).removed;
}

/** Downloads the filtered conversations as a CSV file (the download needs the sign-in header). */
export async function downloadConversationsCsv(filters: ConversationFilters): Promise<void> {
  const { offset: _o, limit: _l, ...rest } = filters;
  const response = await adminFetch(`/api/conversations/export.csv${conversationQuery(rest)}`);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `docent-conversations-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function listDocuments(): Promise<{ documents: DocumentRecord[]; unanswered: UnansweredQuestion[] }> {
  return (await adminFetch('/api/documents')).json();
}

export type DuplicateChoice = 'ask' | 'replace' | 'keep';

/**
 * Uploads one file and reports progress (0 to 1). fetch() can't report upload
 * progress, so this uses XMLHttpRequest. A file with the same name as one already
 * there fails with status 409 and `body.duplicateOf`, unless `onDuplicate` says what to do.
 */
export function uploadDocument(
  file: File,
  options: { onDuplicate?: DuplicateChoice; onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<{ documents: DocumentRecord[]; rejected: RejectedFile[] }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}/api/documents?onDuplicate=${options.onDuplicate ?? 'ask'}`);
    const token = adminToken.get();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new ApiError(`Can't reach the API at ${API_URL}. Is it running?`, 0));
    xhr.onabort = () => reject(new ApiError('Upload cancelled.', 0));
    xhr.onload = () => {
      let body: Record<string, any> = {};
      try {
        body = JSON.parse(xhr.responseText || '{}');
      } catch {
        // Not JSON; use the status alone.
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        options.onProgress?.(1);
        resolve({ documents: body.documents ?? [], rejected: body.rejected ?? [] });
        return;
      }
      if (xhr.status === 401) {
        adminToken.clear();
        goToSignIn();
      }
      const message = Array.isArray(body.message) ? body.message.join(' ') : (body.message ?? `Upload failed (HTTP ${xhr.status})`);
      reject(new ApiError(message, xhr.status, body));
    };
    options.signal?.addEventListener('abort', () => xhr.abort());
    const form = new FormData();
    form.append('files', file);
    xhr.send(form);
  });
}

/** Uploads several files at once (used by tests and scripts; the page uploads one at a time). */
export async function uploadDocuments(files: File[]): Promise<DocumentRecord[]> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  const response = await adminFetch('/api/documents', { method: 'POST', body: form });
  return (await response.json()).documents;
}

export async function getPassages(id: string): Promise<{ document: DocumentRecord; passages: Passage[] }> {
  return (await adminFetch(`/api/documents/${id}/passages`)).json();
}

/** keepalive lets a removal held back for Undo still finish when the tab is closing. */
export async function deleteDocument(id: string): Promise<void> {
  await adminFetch(`/api/documents/${id}`, { method: 'DELETE', keepalive: true });
}

export async function reindexDocument(id: string): Promise<void> {
  await adminFetch(`/api/documents/${id}/reindex`, { method: 'POST' });
}

export type ChatStreamEvent =
  | { type: 'sources'; sources: ChatSource[] }
  | { type: 'token'; text: string }
  | {
      type: 'done';
      conversationId: string;
      /** The saved answer, for thumbs up/down and "ask a person". Null when nothing was saved. */
      turnId: string | null;
      found: boolean;
      cited: number[];
      /** The bot has no ready documents yet, so nothing could be found. */
      noDocuments?: boolean;
    }
  | { type: 'error'; message: string };

/** Sends a question and calls onEvent for each streamed event until the answer is complete. */
export async function streamChat(
  input: { message: string; conversationId?: string; history: HistoryTurn[]; source?: 'test' },
  onEvent: (event: ChatStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'text/event-stream' };
  // Chat test sends the sign-in so the question is logged as Test, not as a visitor.
  if (input.source === 'test' && adminToken.get()) headers.Authorization = `Bearer ${adminToken.get()}`;
  try {
    response = await fetch(`${API_URL}/api/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
      signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') return;
    throw new ApiError(`Can't reach the API at ${API_URL}. Is it running?`, 0);
  }
  if (!response.ok || !response.body) {
    throw await errorFrom(response, `Chat failed (HTTP ${response.status})`);
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const { events, rest } = parseSseChunk(buffer);
    buffer = rest;
    for (const { event, data } of events) {
      onEvent({ type: event, ...JSON.parse(data) } as ChatStreamEvent);
    }
  }
}

/** Thumbs up or down on one answer; null takes it back. Needs no sign-in. */
export async function sendFeedback(conversationId: string, turnId: string, feedback: Feedback | null): Promise<void> {
  await publicPost('/api/chat/feedback', { conversationId, turnId, feedback });
}

/** "Ask a person": leaves an email for the team to reply to. Needs no sign-in. */
export async function askForPerson(conversationId: string, turnId: string, email: string, note: string): Promise<void> {
  await publicPost('/api/chat/handoff', { conversationId, turnId, email, note });
}

async function publicPost(path: string, body: unknown): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(`Can't reach the API at ${API_URL}. Is it running?`, 0);
  }
  if (!response.ok) throw await errorFrom(response, `Request failed (HTTP ${response.status})`);
}

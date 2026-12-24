/**
 * All runtime settings come from environment variables, read once at start-up.
 * Every AI provider sits behind an OpenAI-compatible URL, so switching from
 * local Ollama to a hosted free tier (Groq, Gemini) is a settings change only.
 */
export type StoreKind = 'memory' | 'postgres';
export type AiProvider = 'openai-compatible' | 'fake';

export interface AppConfig {
  port: number;
  corsOrigins: string[];
  /**
   * When set, the console needs a sign-in. It is the owner's first password, and it also
   * works as a server key (`Authorization: Bearer <token>`) for scripts and tests.
   * With no ADMIN_TOKEN the console is open to anyone who can reach it (local use only).
   */
  adminToken: string | undefined;
  auth: {
    /** The owner account made on first start; sign in with it and ADMIN_TOKEN as the password. */
    ownerEmail: string;
    /** How long a sign-in lasts before the person has to sign in again. */
    sessionDays: number;
  };
  store: StoreKind;
  databaseUrl: string | undefined;
  ai: {
    provider: AiProvider;
    chat: { baseUrl: string; model: string; apiKey: string | undefined; temperature: number };
    embeddings: {
      baseUrl: string;
      model: string;
      apiKey: string | undefined;
      dimensions: number;
      batchSize: number;
      /** Cut longer vectors to `dimensions` (Matryoshka models such as Gemini's). */
      shorten: boolean;
    };
  };
  retrieval: {
    /** How many results each search (vector and keyword) returns before fusion. */
    candidates: number;
    /** How many passages go into the prompt. */
    topK: number;
    /** Vector results below this cosine similarity are dropped. Tune it with the eval script. */
    minVectorScore: number;
  };
  chunking: { size: number; overlap: number };
  upload: { maxMb: number };
  rateLimit: {
    /** Questions one visitor (IP address) may ask per minute. 0 turns the limit off. */
    chatPerMinute: number;
    /** Set when the API runs behind a proxy (Render, Fly, nginx), so the visitor's own IP is used. */
    trustProxy: boolean;
  };
  bot: { id: string; name: string; notFoundMessage: string };
  /** A public demo: sample documents and a read-only account whose sign-in is published. */
  demo: {
    /** Index the files in `docsDir` on start when the bot has no documents yet. */
    seed: boolean;
    docsDir: string;
    /** The shared read-only (viewer) account. Its password can't be changed and it is never locked. */
    viewer: { email: string; password: string } | undefined;
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export class ConfigError extends Error {}

function str(env: NodeJS.ProcessEnv, key: string, fallback: string): string {
  const value = env[key]?.trim();
  return value ? value : fallback;
}

function optional(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function num(env: NodeJS.ProcessEnv, key: string, fallback: number, min = 0): number {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min) {
    throw new ConfigError(`${key} must be a number of at least ${min}, got "${raw}"`);
  }
  return value;
}

function oneOf<T extends string>(env: NodeJS.ProcessEnv, key: string, allowed: readonly T[], fallback: T): T {
  const value = str(env, key, fallback);
  if (!(allowed as readonly string[]).includes(value)) {
    throw new ConfigError(`${key} must be one of ${allowed.join(', ')}, got "${value}"`);
  }
  return value as T;
}

const trimSlash = (url: string) => url.replace(/\/+$/, '');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const store = oneOf(env, 'VECTOR_STORE', ['memory', 'postgres'] as const, 'memory');
  const databaseUrl = optional(env, 'DATABASE_URL');
  if (store === 'postgres' && !databaseUrl) {
    throw new ConfigError('VECTOR_STORE=postgres needs DATABASE_URL');
  }

  const provider = oneOf(env, 'AI_PROVIDER', ['openai-compatible', 'fake'] as const, 'openai-compatible');
  const chatBaseUrl = trimSlash(str(env, 'CHAT_BASE_URL', 'http://localhost:11434/v1'));

  return {
    port: num(env, 'PORT', 3001, 1),
    corsOrigins: str(env, 'CORS_ORIGINS', 'http://localhost:3000')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    adminToken: optional(env, 'ADMIN_TOKEN'),
    auth: {
      ownerEmail: str(env, 'OWNER_EMAIL', 'owner@docent.local').toLowerCase(),
      sessionDays: num(env, 'SESSION_DAYS', 7, 1),
    },
    store,
    databaseUrl,
    ai: {
      provider,
      chat: {
        baseUrl: chatBaseUrl,
        model: str(env, 'CHAT_MODEL', 'llama3.2:3b'),
        apiKey: optional(env, 'CHAT_API_KEY'),
        temperature: num(env, 'CHAT_TEMPERATURE', 0.1),
      },
      embeddings: {
        baseUrl: trimSlash(str(env, 'EMBEDDING_BASE_URL', chatBaseUrl)),
        model: str(env, 'EMBEDDING_MODEL', 'nomic-embed-text'),
        apiKey: optional(env, 'EMBEDDING_API_KEY') ?? optional(env, 'CHAT_API_KEY'),
        dimensions: num(env, 'EMBEDDING_DIMENSIONS', provider === 'fake' ? 256 : 768, 1),
        batchSize: num(env, 'EMBEDDING_BATCH_SIZE', 32, 1),
        shorten: oneOf(env, 'EMBEDDING_SHORTEN', ['true', 'false'] as const, 'false') === 'true',
      },
    },
    retrieval: {
      candidates: num(env, 'RETRIEVAL_CANDIDATES', 20, 1),
      topK: num(env, 'RETRIEVAL_TOP_K', 6, 1),
      minVectorScore: num(env, 'RETRIEVAL_MIN_VECTOR_SCORE', 0.3),
    },
    chunking: {
      size: num(env, 'CHUNK_SIZE', 1000, 200),
      overlap: num(env, 'CHUNK_OVERLAP', 150),
    },
    upload: { maxMb: num(env, 'UPLOAD_MAX_MB', 10, 1) },
    rateLimit: {
      chatPerMinute: num(env, 'CHAT_RATE_LIMIT_PER_MINUTE', 20),
      trustProxy: oneOf(env, 'TRUST_PROXY', ['true', 'false'] as const, 'false') === 'true',
    },
    bot: {
      id: str(env, 'BOT_ID', 'default'),
      name: str(env, 'BOT_NAME', 'Docs assistant'),
      notFoundMessage: str(
        env,
        'BOT_NOT_FOUND_MESSAGE',
        "I couldn't find that in the documents, so I don't want to guess.",
      ),
    },
    demo: demoConfig(env),
  };
}

function demoConfig(env: NodeJS.ProcessEnv): AppConfig['demo'] {
  const email = optional(env, 'DEMO_VIEWER_EMAIL')?.toLowerCase();
  const password = optional(env, 'DEMO_VIEWER_PASSWORD');
  if (!!email !== !!password) {
    throw new ConfigError('Set both DEMO_VIEWER_EMAIL and DEMO_VIEWER_PASSWORD, or neither');
  }
  if (password && password.length < 10) {
    throw new ConfigError('DEMO_VIEWER_PASSWORD must be at least 10 characters');
  }
  return {
    seed: oneOf(env, 'DEMO_SEED', ['true', 'false'] as const, 'false') === 'true',
    // Relative to where the API starts (apps/api), so the default is the repository's sample-docs.
    docsDir: str(env, 'DEMO_DOCS_DIR', '../../sample-docs'),
    viewer: email && password ? { email, password } : undefined,
  };
}

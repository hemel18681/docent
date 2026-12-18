export interface EmbeddingModel {
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatModel {
  /** Streams the answer as text pieces. Stops early when the signal aborts. */
  stream(messages: ChatMessage[], options?: { signal?: AbortSignal }): AsyncIterable<string>;
}

export const EMBEDDING_MODEL = Symbol('EMBEDDING_MODEL');
export const CHAT_MODEL = Symbol('CHAT_MODEL');

export class AiProviderError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

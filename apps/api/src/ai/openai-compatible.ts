import { AiProviderError, ChatMessage, ChatModel, EmbeddingModel } from './types';
import { readSseData } from './sse';

/**
 * One client for every provider that speaks the OpenAI REST shape:
 * Ollama (http://localhost:11434/v1), Groq (https://api.groq.com/openai/v1),
 * Gemini (https://generativelanguage.googleapis.com/v1beta/openai), OpenAI itself, and more.
 */
interface ClientOptions {
  baseUrl: string;
  model: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

function headers(apiKey?: string): Record<string, string> {
  const result: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) result.Authorization = `Bearer ${apiKey}`;
  return result;
}

async function failure(response: Response, what: string): Promise<AiProviderError> {
  let detail = '';
  try {
    detail = (await response.text()).slice(0, 300);
  } catch {
    // The body is only for the log message.
  }
  return new AiProviderError(`${what} failed with HTTP ${response.status}: ${detail}`, response.status);
}

/** Keeps the first `size` values and rescales them to length 1, as Matryoshka models expect. */
export function shorten(vector: number[], size: number): number[] {
  const head = vector.slice(0, size);
  const length = Math.sqrt(head.reduce((sum, value) => sum + value * value, 0));
  return length > 0 ? head.map((value) => value / length) : head;
}

export class OpenAiCompatibleEmbeddings implements EmbeddingModel {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly options: ClientOptions & {
      dimensions: number;
      batchSize: number;
      /**
       * For models trained to allow shorter vectors (Matryoshka), such as Gemini's embedding models:
       * a longer vector is cut to `dimensions` and rescaled to length 1, so it fits a smaller
       * pgvector column (HNSW indexes take at most 2,000 dimensions).
       */
      shorten?: boolean;
    },
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  get dimensions(): number {
    return this.options.dimensions;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += this.options.batchSize) {
      const batch = texts.slice(start, start + this.options.batchSize);
      const response = await this.fetchImpl(`${this.options.baseUrl}/embeddings`, {
        method: 'POST',
        headers: headers(this.options.apiKey),
        body: JSON.stringify({ model: this.options.model, input: batch }),
      });
      if (!response.ok) throw await failure(response, 'Embedding request');

      const json = (await response.json()) as { data?: { index: number; embedding: number[] }[] };
      const rows = [...(json.data ?? [])].sort((a, b) => a.index - b.index);
      if (rows.length !== batch.length) {
        throw new AiProviderError(`Expected ${batch.length} embeddings, got ${rows.length}`);
      }
      for (const row of rows) {
        let embedding = row.embedding;
        if (this.options.shorten && embedding.length > this.dimensions) {
          embedding = shorten(embedding, this.dimensions);
        }
        if (embedding.length !== this.dimensions) {
          throw new AiProviderError(
            `Embedding has ${row.embedding.length} dimensions but EMBEDDING_DIMENSIONS is ${this.dimensions}`,
          );
        }
        vectors.push(embedding);
      }
    }
    return vectors;
  }
}

export class OpenAiCompatibleChat implements ChatModel {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: ClientOptions & { temperature: number }) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async *stream(messages: ChatMessage[], { signal }: { signal?: AbortSignal } = {}): AsyncIterable<string> {
    const response = await this.fetchImpl(`${this.options.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: headers(this.options.apiKey),
      body: JSON.stringify({
        model: this.options.model,
        messages,
        temperature: this.options.temperature,
        stream: true,
      }),
      signal,
    });
    if (!response.ok) throw await failure(response, 'Chat request');
    if (!response.body) throw new AiProviderError('Chat response has no body');

    for await (const data of readSseData(response.body)) {
      if (data === '[DONE]') return;
      let parsed: { choices?: { delta?: { content?: string | null } }[]; error?: { message?: string } };
      try {
        parsed = JSON.parse(data);
      } catch {
        continue; // Skip keep-alive or malformed lines rather than failing the whole answer.
      }
      if (parsed.error) throw new AiProviderError(parsed.error.message ?? 'Chat stream error');
      const piece = parsed.choices?.[0]?.delta?.content;
      if (piece) yield piece;
    }
  }
}

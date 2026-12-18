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

export class OpenAiCompatibleEmbeddings implements EmbeddingModel {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly options: ClientOptions & { dimensions: number; batchSize: number },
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
        if (row.embedding.length !== this.dimensions) {
          throw new AiProviderError(
            `Embedding has ${row.embedding.length} dimensions but EMBEDDING_DIMENSIONS is ${this.dimensions}`,
          );
        }
        vectors.push(row.embedding);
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

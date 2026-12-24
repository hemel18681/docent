import { OpenAiCompatibleChat, OpenAiCompatibleEmbeddings } from '../src/ai/openai-compatible';
import { AiProviderError } from '../src/ai/types';

/** Builds a streaming body that arrives in awkward pieces, like a real network. */
function streamOf(text: string, pieceSize = 7): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(offset, offset + pieceSize));
      offset += pieceSize;
    },
  });
}

describe('OpenAiCompatibleChat', () => {
  it('streams content pieces from an SSE body split across reads', async () => {
    const body =
      'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n' +
      ': keep-alive comment\n\n' +
      'data: {"choices":[{"delta":{"content":"Refunds take "}}]}\r\n\r\n' +
      'data: {"choices":[{"delta":{"content":"5 days [1]."}}]}\n\n' +
      'data: [DONE]\n\n';
    const fetchImpl = jest.fn(async () => new Response(streamOf(body), { status: 200 }));
    const chat = new OpenAiCompatibleChat({
      baseUrl: 'http://model.test/v1',
      model: 'm',
      apiKey: 'secret',
      temperature: 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    let answer = '';
    for await (const piece of chat.stream([{ role: 'user', content: 'hi' }])) answer += piece;
    expect(answer).toBe('Refunds take 5 days [1].');

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://model.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
    expect(JSON.parse(init.body as string)).toMatchObject({ model: 'm', stream: true });
  });

  it('turns an HTTP error into AiProviderError', async () => {
    const fetchImpl = async () => new Response('rate limited', { status: 429 });
    const chat = new OpenAiCompatibleChat({
      baseUrl: 'http://x',
      model: 'm',
      temperature: 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const run = async () => {
      for await (const _ of chat.stream([])) void _;
    };
    await expect(run()).rejects.toBeInstanceOf(AiProviderError);
  });
});

describe('OpenAiCompatibleEmbeddings', () => {
  it('batches requests and keeps the input order', async () => {
    const calls: string[][] = [];
    const fetchImpl = async (_url: string, init: RequestInit) => {
      const input = JSON.parse(init.body as string).input as string[];
      calls.push(input);
      // Reply out of order on purpose: the client must sort by index.
      const data = input.map((text, index) => ({ index, embedding: [text.length, index] })).reverse();
      return new Response(JSON.stringify({ data }), { status: 200 });
    };
    const embeddings = new OpenAiCompatibleEmbeddings({
      baseUrl: 'http://x',
      model: 'e',
      dimensions: 2,
      batchSize: 2,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const vectors = await embeddings.embed(['a', 'bb', 'ccc']);
    expect(calls).toEqual([['a', 'bb'], ['ccc']]);
    expect(vectors).toEqual([
      [1, 0],
      [2, 1],
      [3, 0],
    ]);
  });

  it('fails clearly when the model returns a different vector size', async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 2, 3] }] }), { status: 200 });
    const embeddings = new OpenAiCompatibleEmbeddings({
      baseUrl: 'http://x',
      model: 'e',
      dimensions: 768,
      batchSize: 8,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(embeddings.embed(['a'])).rejects.toThrow(/EMBEDDING_DIMENSIONS/);
  });

  it('shortens longer vectors to unit length when EMBEDDING_SHORTEN is on', async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ data: [{ index: 0, embedding: [3, 4, 12, 99] }] }), { status: 200 });
    const make = (shorten: boolean) =>
      new OpenAiCompatibleEmbeddings({
        baseUrl: 'http://x',
        model: 'e',
        dimensions: 2,
        batchSize: 8,
        shorten,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
    const [vector] = await make(true).embed(['a']);
    expect(vector[0]).toBeCloseTo(0.6);
    expect(vector[1]).toBeCloseTo(0.8);
    // Off by default: a size mismatch is still an error, so a wrong model is caught early.
    await expect(make(false).embed(['a'])).rejects.toThrow(/EMBEDDING_DIMENSIONS/);
  });

  it('never pads a shorter vector', async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 2] }] }), { status: 200 });
    const embeddings = new OpenAiCompatibleEmbeddings({
      baseUrl: 'http://x',
      model: 'e',
      dimensions: 3,
      batchSize: 8,
      shorten: true,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(embeddings.embed(['a'])).rejects.toThrow(/EMBEDDING_DIMENSIONS/);
  });
});

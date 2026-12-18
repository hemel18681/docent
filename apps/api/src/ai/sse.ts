/**
 * Reads a Server-Sent Events body and yields each `data:` payload.
 * Works on any ReadableStream<Uint8Array>, so it is easy to test with a fake body.
 */
export async function* readSseData(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let dataLines: string[] = [];

  const flushEvent = function* () {
    if (dataLines.length > 0) {
      yield dataLines.join('\n');
      dataLines = [];
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let newline: number;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        let line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);

        if (line === '') {
          yield* flushEvent();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).replace(/^ /, ''));
        }
        // Comments (":") and other fields (event:, id:, retry:) are not needed here.
      }
    }
    buffer += decoder.decode();
    if (buffer.startsWith('data:')) dataLines.push(buffer.slice(5).replace(/^ /, ''));
    yield* flushEvent();
  } finally {
    reader.releaseLock();
  }
}

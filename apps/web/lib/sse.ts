export interface SseMessage {
  event: string;
  data: string;
}

/**
 * Splits a growing SSE text buffer into complete events.
 * Returns the events and whatever is left over for the next read.
 */
export function parseSseChunk(buffer: string): { events: SseMessage[]; rest: string } {
  const events: SseMessage[] = [];
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (data.length > 0) events.push({ event, data: data.join('\n') });
  }
  return { events, rest };
}

/** Splits an answer into text and citation markers like [2], for rendering buttons. */
export function splitCitations(text: string): ({ kind: 'text'; value: string } | { kind: 'cite'; n: number })[] {
  const parts: ({ kind: 'text'; value: string } | { kind: 'cite'; n: number })[] = [];
  for (const piece of text.split(/(\[\d{1,2}\])/)) {
    if (!piece) continue;
    const match = piece.match(/^\[(\d{1,2})\]$/);
    parts.push(match ? { kind: 'cite', n: Number(match[1]) } : { kind: 'text', value: piece });
  }
  return parts;
}

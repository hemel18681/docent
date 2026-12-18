import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSseChunk, splitCitations } from './sse.ts';

test('parseSseChunk returns complete events and keeps the unfinished rest', () => {
  const { events, rest } = parseSseChunk('event: token\ndata: {"text":"Hi"}\n\nevent: done\r\ndata: {"a"');
  assert.deepEqual(events, [{ event: 'token', data: '{"text":"Hi"}' }]);
  assert.equal(rest, 'event: done\ndata: {"a"');
});

test('splitCitations turns [n] into citation parts', () => {
  assert.deepEqual(splitCitations('Free over $50 [1][2].'), [
    { kind: 'text', value: 'Free over $50 ' },
    { kind: 'cite', n: 1 },
    { kind: 'cite', n: 2 },
    { kind: 'text', value: '.' },
  ]);
});

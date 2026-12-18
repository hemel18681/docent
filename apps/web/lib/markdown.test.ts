import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBlocks, parseInline, plainText } from './markdown.ts';

test('reads headings, paragraphs, lists and tables', () => {
  const blocks = parseBlocks(
    '# Returns\n\nUnused bikes come back within\n30 days.\n\n1. Pack it\n2. Ship it\n\n- One\n  more line\n\n| A | B |\n|---|:-:|\n| 1 | 2 |\n\n---\n> Quoted',
  );
  assert.deepEqual(blocks, [
    { kind: 'heading', level: 1, text: 'Returns' },
    { kind: 'paragraph', text: 'Unused bikes come back within 30 days.' },
    { kind: 'list', ordered: true, items: ['Pack it', 'Ship it'] },
    { kind: 'list', ordered: false, items: ['One more line'] },
    { kind: 'table', header: ['A', 'B'], rows: [['1', '2']] },
    { kind: 'paragraph', text: 'Quoted' },
  ]);
});

test('a pipe in plain text is not a table', () => {
  assert.deepEqual(parseBlocks('Sizes | colours'), [{ kind: 'paragraph', text: 'Sizes | colours' }]);
});

test('reads bold, code and links as data, never as HTML', () => {
  assert.deepEqual(parseInline('Call **support** or see [the page](https://x.example) `v2` <b>hi</b>'), [
    { kind: 'text', value: 'Call ' },
    { kind: 'strong', value: 'support' },
    { kind: 'text', value: ' or see the page ' },
    { kind: 'code', value: 'v2' },
    { kind: 'text', value: ' <b>hi</b>' },
  ]);
  assert.equal(plainText('*Free* shipping, __always__'), 'Free shipping, always');
});

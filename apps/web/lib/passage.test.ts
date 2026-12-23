import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { answerMeta, citedSources, citingSentence, matchLabel, passageView, splitPassage } from './passage.ts';
import { embedCode, frameAncestors } from './widget.ts';

const passage =
  'Frames are covered for the life of the bike. Batteries and motors are covered against defects for 2 years from delivery. Normal loss of range is not a defect.';

test('highlights the sentence the answer used, with the text around it', () => {
  const answer = 'Your bike frame is covered for life [2]. A battery is covered for 2 years [1].';
  const hint = citingSentence(answer, 1);
  assert.equal(hint, 'A battery is covered for 2 years [1].');
  const { before, quote, after } = splitPassage(passage, 'Batteries are covered for 2 years from delivery');
  assert.equal(before, 'Frames are covered for the life of the bike.');
  assert.equal(quote, 'Batteries and motors are covered against defects for 2 years from delivery.');
  assert.equal(after, 'Normal loss of range is not a defect.');
});

test('highlights the whole passage when nothing overlaps', () => {
  assert.deepEqual(splitPassage('Store hours are 9 to 5.', 'xyz'), { before: '', quote: 'Store hours are 9 to 5.', after: '' });
});

test('counts the passages and documents an answer cited', () => {
  const source = (n: number, documentId: string) => ({ n, documentId, chunkId: `${n}`, filename: 'f', page: 1, text: '' });
  const sources = [source(1, 'a'), source(2, 'a'), source(3, 'b'), source(4, 'c')];
  assert.equal(answerMeta(sources, [1, 2, 3]), 'From 3 passages in 2 documents');
  assert.equal(answerMeta(sources, [4]), 'From 1 passage in 1 document');
});

test('says how a passage was found', () => {
  assert.equal(matchLabel(['vector', 'keyword']), 'Match: meaning and exact words.');
  assert.equal(matchLabel(['keyword']), 'Match: exact words.');
  assert.equal(matchLabel(['vector']), 'Match: meaning.');
  assert.equal(matchLabel(undefined), '');
});

test('lets only the listed websites frame the widget', () => {
  assert.equal(frameAncestors([]), "frame-ancestors 'self'");
  assert.equal(
    frameAncestors(['northwind.example', 'localhost', 'bad domain;script-src *']),
    "frame-ancestors 'self' https://northwind.example http://localhost:* http://127.0.0.1:*",
  );
  assert.equal(embedCode('https://docent.example/'), '<script src="https://docent.example/widget.js" defer></script>');
});

test('uses the sentence before a citation that comes after the full stop', () => {
  // The demo model writes "…days. [1]"; the bare "[1]" used to mark the whole passage.
  assert.equal(
    citingSentence('According to the documents: Refunds take 5 days. [1]', 1),
    'According to the documents: Refunds take 5 days. [1]',
  );
});

test('lays a Markdown passage out as blocks and marks only the cited row or sentence', () => {
  const text = [
    '## Frame sizes',
    '',
    'Pick by height. Ask us if unsure.',
    '',
    '| Height | Frame |',
    '| --- | --- |',
    '| 160-170 cm | 50 cm |',
    '| 170-180 cm | 54 cm |',
    '',
    '- **Free** fitting in store',
  ].join('\n');
  const view = passageView(text, 'A rider 172 cm tall needs the 54 cm frame [1].');
  assert.deepEqual(
    view.map((b) => b.kind),
    ['heading', 'paragraph', 'table', 'list'],
  );
  const table = view[2] as Extract<(typeof view)[number], { kind: 'table' }>;
  assert.deepEqual(table.header, ['Height', 'Frame']);
  assert.deepEqual(
    table.rows.map((r) => r.marked),
    [false, true],
  );
  const list = view[3] as Extract<(typeof view)[number], { kind: 'list' }>;
  assert.equal(list.items[0].text, 'Free fitting in store');
  // No Markdown symbols reach the screen.
  assert.ok(!JSON.stringify(view).match(/##|\*\*|\| ---/));
});

test('marks nothing in a passage the answer did not cite', () => {
  const view = passageView('Frames have a lifetime warranty.', null);
  assert.deepEqual(view, [{ kind: 'paragraph', units: [{ text: 'Frames have a lifetime warranty.', marked: false }] }]);
});

test('lists only the cited sources, so "1 passage" and "Source 1 of 1" agree', () => {
  const sources = [{ n: 2 }, { n: 1 }, { n: 3 }];
  assert.deepEqual(citedSources(sources, [3, 1]), [{ n: 1 }, { n: 3 }]);
  assert.deepEqual(citedSources(sources, []), []);
});

test('keeps email addresses and decimals inside one sentence', () => {
  const view = passageView('Email support@northwind.example with photos. It takes 1.5 days.', 'It takes 1.5 days.');
  assert.equal(view[0].kind, 'paragraph');
  if (view[0].kind !== 'paragraph') return;
  assert.deepEqual(
    view[0].units.map((u) => [u.text, u.marked]),
    [
      ['Email support@northwind.example with photos.', false],
      ['It takes 1.5 days.', true],
    ],
  );
});

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { askedLine, documentsSummary, fileKind, formatSize, formatUntil, formatWhen, initial, uploadProblem, whenPhrase } from './format.ts';

test('file sizes and kinds read the way people say them', () => {
  assert.equal(formatSize(8 * 1024), '8 KB');
  assert.equal(formatSize(200), '200 bytes');
  assert.equal(formatSize(13), '13 bytes');
  assert.equal(formatSize(0), 'Empty file');
  assert.equal(formatSize(6.1 * 1024 * 1024), '6.1 MB');
  assert.equal(fileKind('Warranty.PDF'), 'PDF');
  assert.equal(fileKind('returns.docx'), 'Word');
  assert.equal(fileKind('stores.md'), 'Markdown');
  assert.equal(fileKind('notes.txt'), 'Text');
});

test('times in lists are short and relative', () => {
  const now = new Date(2026, 11, 17, 15, 40);
  assert.equal(formatWhen(new Date(2026, 11, 17, 15, 39), now), 'Just now');
  assert.equal(formatWhen(new Date(2026, 11, 17, 15, 28), now), '12 min ago');
  assert.equal(formatWhen(new Date(2026, 11, 17, 9, 5), now), '9:05 AM');
  assert.equal(formatWhen(new Date(2026, 11, 16, 20, 0), now), 'Yesterday');
  assert.equal(formatWhen(new Date(2026, 11, 14, 10, 0), now), 'Dec 14');
  assert.equal(formatWhen(new Date(2025, 11, 14, 10, 0), now), 'Dec 14, 2025');
});

test('the side bar sums up the documents', () => {
  assert.equal(documentsSummary([]), 'No documents yet');
  assert.equal(documentsSummary(['ready']), '1 document, ready');
  assert.equal(documentsSummary(Array(12).fill('ready')), '12 documents, all ready');
  assert.equal(documentsSummary(['ready', 'failed', 'processing']), '3 documents, 1 needs attention');
  assert.equal(documentsSummary(['ready', 'queued']), '2 documents, 1 being read');
  assert.equal(initial(' northwind'), 'N');
  assert.equal(initial(''), 'D');
});

test('unanswered questions say how often and when, as a sentence', () => {
  const now = new Date(2026, 11, 17, 15, 40);
  assert.equal(askedLine(1, new Date(2026, 11, 17, 15, 39), now), 'Asked once, last asked just now');
  assert.equal(askedLine(2, new Date(2026, 11, 17, 9, 5), now), 'Asked twice, last asked at 9:05 AM');
  assert.equal(askedLine(5, new Date(2026, 11, 16, 20, 0), now), 'Asked 5 times, last asked yesterday');
  assert.equal(askedLine(3, new Date(2026, 11, 14, 10, 0), now), 'Asked 3 times, last asked on Dec 14');
});

test('files the bot cannot read are caught before upload, with a reason', () => {
  assert.equal(uploadProblem('returns.md', 120), null);
  assert.match(uploadProblem('prices.csv', 120) ?? '', /can't be added/);
  assert.match(uploadProblem('notes', 120) ?? '', /can't be added/);
  assert.match(uploadProblem('blank.txt', 0) ?? '', /empty/);
  assert.match(uploadProblem('big.pdf', 12 * 1024 * 1024) ?? '', /12\.0 MB, and files can be up to 10 MB/);
});

test('says when a lockout ends as a clock time', () => {
  const now = new Date(2026, 11, 21, 18, 50);
  assert.equal(formatUntil(new Date(2026, 11, 21, 19, 5), now), '7:05 PM');
  assert.equal(formatUntil(new Date(2026, 11, 22, 0, 10), now), 'tomorrow at 12:10 AM');
});

test('relative times read well inside a sentence', () => {
  const now = new Date(2026, 11, 21, 18, 50);
  assert.equal(whenPhrase(new Date(2026, 11, 21, 18, 49), now), 'just now');
  assert.equal(whenPhrase(new Date(2026, 11, 21, 9, 5), now), 'at 9:05 AM');
  assert.equal(whenPhrase(new Date(2026, 11, 20, 9, 5), now), 'yesterday');
});

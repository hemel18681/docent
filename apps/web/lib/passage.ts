import type { ChatSource } from './api';
import { parseBlocks, plainText } from './markdown.ts';

/** Words too common to say which sentence a passage and an answer share. */
const COMMON = new Set(
  'the a an and or of to in on for is are was be by it its this that with as at from can you your we our not no has have will'.split(
    ' ',
  ),
);

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1 && !COMMON.has(w));

/** A full stop only ends a sentence before a space or the end, so "northwind.example" and "1.5" stay whole. */
function sentences(text: string): string[] {
  return text.match(/[^\n]+?(?:[.!?]+(?=\s|$)|\n|$)\s*/g) ?? [text];
}

const CITATIONS = /\[\d{1,2}\]/g;

/**
 * The answer sentence that cites source n, used to find the matching part of the passage.
 * A marker often comes after the full stop ("…5 days. [1]"); then the sentence before it is the one.
 */
export function citingSentence(answer: string, n: number): string {
  const parts = sentences(answer);
  const index = parts.findIndex((s) => s.includes(`[${n}]`));
  if (index < 0) return answer;
  const own = parts[index];
  if (words(own.replace(CITATIONS, '')).length === 0 && index > 0) return `${parts[index - 1].trim()} ${own.trim()}`;
  return own.trim();
}

/**
 * Splits a passage into the text before, the sentence the answer used (highlighted),
 * and the text after. When nothing overlaps, the whole passage is highlighted.
 */
export function splitPassage(text: string, hint: string): { before: string; quote: string; after: string } {
  const parts = sentences(text);
  const wanted = new Set(words(hint));
  let best = -1;
  let bestScore = 0;
  parts.forEach((part, index) => {
    const score = words(part).filter((w) => wanted.has(w)).length;
    if (score > bestScore) {
      best = index;
      bestScore = score;
    }
  });
  if (best < 0) return { before: '', quote: text.trim(), after: '' };
  return {
    before: parts.slice(0, best).join('').trim(),
    quote: parts[best].trim(),
    after: parts.slice(best + 1).join('').trim(),
  };
}

export interface Unit {
  text: string;
  marked: boolean;
}

export type PassageBlock =
  | { kind: 'heading'; level: number; unit: Unit }
  | { kind: 'paragraph'; units: Unit[] }
  | { kind: 'list'; ordered: boolean; items: Unit[] }
  | { kind: 'table'; header: string[]; rows: (Unit & { cells: string[] })[] };

/**
 * A passage laid out as its document had it (headings, lists, tables), with the one
 * sentence, list item or table row that the answer used marked. With no hint (the
 * answer didn't cite this passage) or no shared words, nothing is marked.
 */
export function passageView(text: string, hint: string | null): PassageBlock[] {
  const blocks: PassageBlock[] = parseBlocks(text).map((block) => {
    switch (block.kind) {
      case 'heading':
        return { kind: 'heading', level: block.level, unit: { text: plainText(block.text), marked: false } };
      case 'paragraph':
        return {
          kind: 'paragraph',
          units: sentences(plainText(block.text))
            .map((s) => s.trim())
            .filter(Boolean)
            .map((s) => ({ text: s, marked: false })),
        };
      case 'list':
        return { kind: 'list', ordered: block.ordered, items: block.items.map((item) => ({ text: plainText(item), marked: false })) };
      case 'table':
        return {
          kind: 'table',
          header: block.header.map(plainText),
          rows: block.rows.map((row) => {
            const cells = row.map(plainText);
            return { cells, text: cells.join(' '), marked: false };
          }),
        };
    }
  });
  if (!hint) return blocks;

  const wanted = new Set(words(hint.replace(CITATIONS, '')));
  const units: Unit[] = blocks.flatMap((block) =>
    block.kind === 'heading' ? [block.unit] : block.kind === 'paragraph' ? block.units : block.kind === 'list' ? block.items : block.rows,
  );
  let best: Unit | null = null;
  let bestScore = 0;
  for (const unit of units) {
    const score = words(unit.text).filter((w) => wanted.has(w)).length;
    // Ties go to the longer unit, so a heading doesn't win over the sentence under it.
    if (score > bestScore || (score === bestScore && score > 0 && best && unit.text.length > best.text.length)) {
      best = unit;
      bestScore = score;
    }
  }
  if (best) best.marked = true;
  return blocks;
}

/** Only the sources the answer cited, in citation order. Found-but-unused passages are left out. */
export function citedSources<T extends { n: number }>(sources: T[], cited: number[] | undefined): T[] {
  if (!cited || cited.length === 0) return [];
  return sources.filter((s) => cited.includes(s.n)).sort((a, b) => a.n - b.n);
}

/** "From 3 passages in 2 documents", counting only the sources the answer cited. */
export function answerMeta(sources: ChatSource[], cited: number[]): string {
  const used = sources.filter((s) => cited.includes(s.n));
  const docs = new Set(used.map((s) => s.documentId)).size;
  const passages = used.length === 1 ? '1 passage' : `${used.length} passages`;
  const documents = docs === 1 ? '1 document' : `${docs} documents`;
  return `From ${passages} in ${documents}`;
}

/** How the passage was found, in plain words. */
export function matchLabel(foundBy: ChatSource['foundBy']): string {
  const meaning = foundBy?.includes('vector');
  const exact = foundBy?.includes('keyword');
  if (meaning && exact) return 'Match: meaning and exact words.';
  if (exact) return 'Match: exact words.';
  if (meaning) return 'Match: meaning.';
  return '';
}

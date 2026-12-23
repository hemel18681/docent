import { createHash } from 'node:crypto';
import { tokenize } from '../common/text';
import { ChatMessage, ChatModel, EmbeddingModel } from './types';

/**
 * Offline stand-ins used by tests, CI and the "no model installed yet" demo.
 * The embedder hashes words into a fixed-size vector, so texts that share words
 * are close. It is not semantic, but it is deterministic and good enough to test
 * the whole pipeline without a network or a GPU.
 */
export class FakeEmbeddings implements EmbeddingModel {
  constructor(readonly dimensions = 256) {}

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.vector(text));
  }

  private vector(text: string): number[] {
    const vector = new Array<number>(this.dimensions).fill(0);
    for (const word of tokenize(text)) {
      const hash = createHash('sha1').update(word).digest();
      const slot = hash.readUInt32BE(0) % this.dimensions;
      vector[slot] += hash[4] & 1 ? 1 : -1;
    }
    const norm = Math.hypot(...vector);
    return norm === 0 ? vector : vector.map((value) => value / norm);
  }
}

/** Removes Markdown markers (#, -, *, **, `, >, "1.") so a quoted line reads as plain prose. */
export function stripMarkdown(line: string): string {
  return line
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d{1,3}[.)]\s+)/, '')
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, '$1$2')
    .replace(/(^|\W)[*_]([^*_\n]+)[*_](?=\W|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits a passage into the sentences a person would quote: on line breaks first
 * (Markdown headings and list items have no full stop), then on sentence ends.
 */
export function quotableSentences(passage: string, question = ''): string[] {
  const out: string[] = [];
  const lines = passage.split(/\n+/);
  for (let i = 0; i < lines.length; i++) {
    if (isTableLine(lines[i])) {
      const table: string[] = [];
      while (i < lines.length && isTableLine(lines[i])) table.push(lines[i++]);
      i--;
      const sentence = tableSentence(table, question);
      if (sentence) out.push(sentence);
      continue;
    }
    out.push(...stripMarkdown(lines[i]).split(/(?<=[.!?])\s+/));
  }
  return out.map((sentence) => sentence.trim()).filter((sentence) => /[a-z0-9]/i.test(sentence));
}

const isTableLine = (line: string) => /^\s*\|.*\|\s*$/.test(line);
const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => stripMarkdown(cell));

/**
 * Turns a Markdown table into one sentence a person could say, so a quote never shows
 * raw pipes. When the question holds a number that falls inside a row's "a to b" range
 * (a 175 cm rider and "170 to 178 cm"), only that row is quoted.
 */
export function tableSentence(lines: string[], question = ''): string {
  const rows = lines.filter((line) => !/^\s*\|?\s*:?-{3,}/.test(line)).map(cellsOf);
  if (rows.length < 2) return rows[0]?.join(', ') ?? '';
  const [header, ...body] = rows;
  const numbers = (question.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  const inRange = body.find((row) =>
    row.some((cell) => {
      const range = cell.match(/(\d+(?:\.\d+)?)\s*(?:to|-|–)\s*(\d+(?:\.\d+)?)/);
      return range && numbers.some((n) => n >= Number(range[1]) && n <= Number(range[2]));
    }),
  );
  const describe = (row: string[]) => row.map((cell, i) => `${i === 0 ? header[i] : header[i].toLowerCase()} ${cell}`.trim()).join(', ');
  if (inRange) return `${describe(inRange)}.`;
  return `${body.map(describe).join('; ')}.`;
}

/** A rough English stem, so "covers", "covered" and "cover" count as one word. */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && /(?:ss|x|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  // "shipping" -> "shipp" -> "ship"
  if (/([b-df-hj-np-tv-z])\1$/.test(w) && !/(?:ll|ss)$/.test(w)) w = w.slice(0, -1);
  return w;
}

/**
 * Answers by quoting the sentence of source [1] that best matches the question.
 * A shared word counts more when few sentences of the passage use it, so "cracks"
 * outweighs "covered" in a warranty that says "not covered" three times. The same word
 * counts fully, another form of it ("refund" for "refunds") counts half.
 * A heading counts half, and when one still wins, the sentence under it is quoted,
 * because a heading alone answers nothing.
 * That keeps the citation format real, so the UI can be built and tested end to end.
 */
export class FakeChat implements ChatModel {
  async *stream(messages: ChatMessage[]): AsyncIterable<string> {
    const prompt = messages[messages.length - 1]?.content ?? '';
    const source = prompt.match(/<source id="1"[^>]*>\s*([\s\S]*?)<\/source>/)?.[1].trim() ?? '';
    const asked = prompt.match(/Question: ([\s\S]*)$/)?.[1] ?? '';
    const headings = new Set(
      source
        .split(/\n+/)
        .filter((line) => /^\s{0,3}#{1,6}\s/.test(line))
        .map(stripMarkdown),
    );
    const units = quotableSentences(source, asked).map((text) => {
      const words = new Set(tokenize(text));
      return { text, words, stems: new Set([...words].map(stem)), heading: headings.has(text) };
    });
    const count = (pick: (unit: (typeof units)[number]) => Set<string>) => {
      const used = new Map<string, number>();
      for (const unit of units) for (const word of pick(unit)) used.set(word, (used.get(word) ?? 0) + 1);
      return used;
    };
    const wordUse = count((unit) => unit.words);
    const stemUse = count((unit) => unit.stems);
    const question = tokenize(asked);

    let bestIndex = -1;
    let bestScore = -1;
    units.forEach((unit, index) => {
      let score = unit.words.size >= 5 ? 0.01 : 0;
      for (const word of question) {
        if (unit.words.has(word)) score += 1 / (wordUse.get(word) ?? 1);
        else if (unit.stems.has(stem(word))) score += 0.5 / (stemUse.get(stem(word)) ?? 1);
      }
      if (unit.heading) score /= 2;
      if (score > bestScore) {
        bestIndex = index;
        bestScore = score;
      }
    });
    // A heading won: quote the first sentence under it instead.
    while (bestIndex >= 0 && units[bestIndex].heading && units[bestIndex + 1] && !units[bestIndex + 1].heading) bestIndex++;
    let best = bestIndex >= 0 ? units[bestIndex].text : '';
    if (best && !/[.!?]$/.test(best)) best += '.';
    const answer = best ? `According to the documents: ${best} [1]` : "I couldn't find that in the documents.";
    for (const word of answer.split(/(?<= )/)) {
      yield word;
    }
  }
}

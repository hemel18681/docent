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
export function quotableSentences(passage: string): string[] {
  return passage
    .split(/\n+/)
    .map(stripMarkdown)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((sentence) => sentence.trim())
    .filter((sentence) => /[a-z0-9]/i.test(sentence));
}

/**
 * Answers by quoting the sentence of source [1] that shares the most words with the question.
 * That keeps the citation format real, so the UI can be built and tested end to end.
 * Headings are skipped when a body sentence matches as well, because a heading alone answers nothing.
 */
export class FakeChat implements ChatModel {
  async *stream(messages: ChatMessage[]): AsyncIterable<string> {
    const prompt = messages[messages.length - 1]?.content ?? '';
    const source = prompt.match(/<source id="1"[^>]*>\s*([\s\S]*?)<\/source>/)?.[1].trim();
    const question = new Set(tokenize(prompt.match(/Question: ([\s\S]*)$/)?.[1] ?? ''));
    let best = '';
    let bestScore = -1;
    for (const sentence of quotableSentences(source ?? '')) {
      const words = tokenize(sentence);
      // Short lines (headings) lose ties to full sentences.
      const score = words.filter((word) => question.has(word)).length + (words.length >= 5 ? 0.5 : 0);
      if (score > bestScore) {
        best = sentence;
        bestScore = score;
      }
    }
    if (best && !/[.!?]$/.test(best)) best += '.';
    const answer = best ? `According to the documents: ${best} [1]` : "I couldn't find that in the documents.";
    for (const word of answer.split(/(?<= )/)) {
      yield word;
    }
  }
}

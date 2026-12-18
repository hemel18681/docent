import { PageText } from '../store/types';

export interface TextChunk {
  page: number;
  text: string;
}

export interface ChunkOptions {
  size: number;
  overlap: number;
}

/**
 * Splits each page into passages of about `size` characters.
 * It breaks on paragraphs first, then sentences, then words, so a passage rarely
 * stops mid-sentence. Each passage starts with the tail of the one before it
 * (`overlap` characters, cut at a word boundary), so a fact that spans the
 * break is still found. Passages never cross pages, so every citation has one page.
 */
export function chunkPages(pages: PageText[], { size, overlap }: ChunkOptions): TextChunk[] {
  if (overlap >= size) throw new Error('Chunk overlap must be smaller than chunk size');
  const chunks: TextChunk[] = [];

  for (const { page, text } of pages) {
    let current = '';
    let previousEndedParagraph = false;

    for (const piece of splitToPieces(text, size)) {
      const separator = previousEndedParagraph ? '\n\n' : ' ';
      if (current && current.length + separator.length + piece.text.length > size) {
        chunks.push({ page, text: current });
        current = tail(current, overlap);
      }
      current = current ? `${current}${separator}${piece.text}` : piece.text;
      previousEndedParagraph = piece.endsParagraph;
    }
    if (current) chunks.push({ page, text: current });
  }

  return dedupeOverlapOnly(chunks, overlap);
}

interface Piece {
  text: string;
  endsParagraph: boolean;
}

/** Pieces are paragraphs, or sentences/words of paragraphs longer than `size`. */
function splitToPieces(text: string, size: number): Piece[] {
  const pieces: Piece[] = [];
  for (const paragraph of text.split(/\n{2,}/)) {
    const trimmed = paragraph.trim();
    if (!trimmed) continue;
    if (trimmed.length <= size) {
      pieces.push({ text: trimmed, endsParagraph: true });
      continue;
    }
    const parts: string[] = [];
    for (const sentence of trimmed.split(/(?<=[.!?])\s+/)) {
      if (sentence.length <= size) {
        parts.push(sentence);
        continue;
      }
      // A "sentence" longer than a whole chunk (tables, lists): fall back to words.
      let line = '';
      for (const word of sentence.split(/\s+/)) {
        if (line && line.length + 1 + word.length > size) {
          parts.push(line);
          line = '';
        }
        line = line ? `${line} ${word}` : word.slice(0, size);
      }
      if (line) parts.push(line);
    }
    parts.forEach((part, index) => pieces.push({ text: part, endsParagraph: index === parts.length - 1 }));
  }
  return pieces;
}

function tail(text: string, overlap: number): string {
  if (overlap <= 0) return '';
  const trimmed = text.trim();
  if (trimmed.length <= overlap) return trimmed;
  const slice = trimmed.slice(-overlap);
  const firstSpace = slice.search(/\s/);
  return firstSpace === -1 ? slice : slice.slice(firstSpace + 1);
}

/** Drops a final chunk that holds nothing but the overlap copied from the previous one. */
function dedupeOverlapOnly(chunks: TextChunk[], overlap: number): TextChunk[] {
  return chunks.filter((chunk, index) => {
    const previous = chunks[index - 1];
    return !(previous && previous.page === chunk.page && chunk.text.length <= overlap && previous.text.endsWith(chunk.text));
  });
}

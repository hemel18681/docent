import { ChunkHit } from '../store/types';

export interface FusedHit extends ChunkHit {
  /** Reciprocal rank fusion score: higher is better. */
  fusedScore: number;
  /** Which searches found this passage. */
  foundBy: ('vector' | 'keyword')[];
}

/**
 * Reciprocal rank fusion: each list adds 1 / (k + rank) for every passage it found.
 * It needs no score calibration between cosine similarity and text rank,
 * which is why it is the usual way to merge vector and keyword results.
 */
export function reciprocalRankFusion(
  lists: { name: 'vector' | 'keyword'; hits: ChunkHit[] }[],
  limit: number,
  k = 60,
): FusedHit[] {
  const fused = new Map<string, FusedHit>();
  for (const { name, hits } of lists) {
    hits.forEach((hit, index) => {
      const existing = fused.get(hit.chunkId);
      const add = 1 / (k + index + 1);
      if (existing) {
        existing.fusedScore += add;
        existing.foundBy.push(name);
      } else {
        fused.set(hit.chunkId, { ...hit, fusedScore: add, foundBy: [name] });
      }
    });
  }
  return [...fused.values()].sort((a, b) => b.fusedScore - a.fusedScore).slice(0, limit);
}

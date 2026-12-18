import { reciprocalRankFusion } from '../src/search/rrf';
import { ChunkHit } from '../src/store/types';

const hit = (id: string, score = 1): ChunkHit => ({
  chunkId: id,
  documentId: 'doc',
  filename: 'a.pdf',
  page: 1,
  text: id,
  score,
});

describe('reciprocalRankFusion', () => {
  it('ranks a passage found by both searches above passages found by one', () => {
    const fused = reciprocalRankFusion(
      [
        { name: 'vector', hits: [hit('a'), hit('b'), hit('c')] },
        { name: 'keyword', hits: [hit('c'), hit('d')] },
      ],
      10,
    );
    expect(fused[0].chunkId).toBe('c');
    expect(fused[0].foundBy).toEqual(['vector', 'keyword']);
    expect(fused.map((h) => h.chunkId).sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('respects the limit', () => {
    const fused = reciprocalRankFusion([{ name: 'vector', hits: [hit('a'), hit('b'), hit('c')] }], 2);
    expect(fused.map((h) => h.chunkId)).toEqual(['a', 'b']);
  });

  it('returns nothing for empty lists', () => {
    expect(reciprocalRankFusion([{ name: 'vector', hits: [] }, { name: 'keyword', hits: [] }], 5)).toEqual([]);
  });
});

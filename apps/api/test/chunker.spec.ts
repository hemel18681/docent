import { chunkPages } from '../src/ingestion/chunker';

const sentence = (n: number) => `Sentence number ${n} explains one small detail of the warranty policy.`;

describe('chunkPages', () => {
  it('keeps a short page as one passage', () => {
    const chunks = chunkPages([{ page: 1, text: 'Short page.' }], { size: 1000, overlap: 150 });
    expect(chunks).toEqual([{ page: 1, text: 'Short page.' }]);
  });

  it('never exceeds size plus overlap, and repeats the tail of the previous passage', () => {
    const text = Array.from({ length: 60 }, (_, i) => sentence(i)).join(' ');
    const chunks = chunkPages([{ page: 3, text }], { size: 300, overlap: 60 });
    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) {
      expect(chunk.page).toBe(3);
      expect(chunk.text.length).toBeLessThanOrEqual(360);
    }
    for (let i = 1; i < chunks.length; i++) {
      const start = chunks[i].text.slice(0, 20);
      expect(chunks[i - 1].text).toContain(start);
    }
  });

  it('keeps every sentence somewhere', () => {
    const text = Array.from({ length: 40 }, (_, i) => sentence(i)).join('\n\n');
    const chunks = chunkPages([{ page: 1, text }], { size: 250, overlap: 40 });
    const all = chunks.map((chunk) => chunk.text).join(' ');
    for (let i = 0; i < 40; i++) expect(all).toContain(sentence(i));
  });

  it('does not let a passage cross pages', () => {
    const chunks = chunkPages(
      [
        { page: 1, text: 'Returns are accepted within 30 days.' },
        { page: 2, text: 'Shipping is free over $50.' },
      ],
      { size: 1000, overlap: 100 },
    );
    expect(chunks).toEqual([
      { page: 1, text: 'Returns are accepted within 30 days.' },
      { page: 2, text: 'Shipping is free over $50.' },
    ]);
  });

  it('splits one huge word-run (a table row) by words', () => {
    const text = Array.from({ length: 400 }, (_, i) => `cell${i}`).join(' ');
    const chunks = chunkPages([{ page: 1, text }], { size: 200, overlap: 0 });
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.every((chunk) => chunk.text.length <= 200)).toBe(true);
  });

  it('rejects an overlap as large as the size', () => {
    expect(() => chunkPages([{ page: 1, text: 'x' }], { size: 100, overlap: 100 })).toThrow();
  });
});

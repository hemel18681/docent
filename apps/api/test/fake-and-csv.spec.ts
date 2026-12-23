import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FakeChat, quotableSentences, stripMarkdown } from '../src/ai/fake';
import { csvCell } from '../src/conversations/csv';
import { parseQuery } from '../src/conversations/conversations.controller';
import { hashPassword, passwordProblem, verifyPassword } from '../src/auth/passwords';
import { detectKind, UnsupportedFileError } from '../src/ingestion/parsers';

async function answer(source: string, question: string) {
  let text = '';
  const prompt = `<source id="1" file="a.md" page="1">\n${source}\n</source>\n\nQuestion: ${question}`;
  for await (const piece of new FakeChat().stream([{ role: 'user', content: prompt }])) text += piece;
  return text;
}

describe('offline model quotes clean sentences', () => {
  it('strips Markdown markers', () => {
    expect(stripMarkdown('## Returns policy')).toBe('Returns policy');
    expect(stripMarkdown('- **Unused** bikes: `30 days`')).toBe('Unused bikes: 30 days');
    expect(stripMarkdown('3. See [the form](https://x.example)')).toBe('See the form');
  });

  it('splits on lines as well as sentence ends', () => {
    expect(quotableSentences('# Shipping\nOrders ship in 2 days. Express is next day.\n\n- Free over $50')).toEqual([
      'Shipping',
      'Orders ship in 2 days.',
      'Express is next day.',
      'Free over $50',
    ]);
  });

  it('answers with the matching list item, not the heading or the whole block', async () => {
    const text = await answer(
      '# Shipping\n\n- Orders ship within 2 working days.\n- Free shipping on orders over $50.',
      'Is shipping free?',
    );
    expect(text).toBe('According to the documents: Free shipping on orders over $50. [1]');
  });

  it('weighs rare words, matches word forms and looks past headings', async () => {
    const warranty = readFileSync(join(__dirname, '../../../sample-docs/warranty.md'), 'utf8');
    expect(await answer(warranty, 'Is my bike covered if the frame cracks?')).toBe(
      'According to the documents: The warranty covers cracks and broken welds that happen during normal riding. [1]',
    );
    expect(await answer(warranty, 'How do I make a claim?')).toBe(
      'According to the documents: Email support@northwind.example with your order number and two photos of the damage. [1]',
    );
  });

  it('reads a table as a sentence and picks the row whose range holds the number asked about', async () => {
    const table = '| Frame size | Rider height |\n| --- | --- |\n| 52 cm | 163 to 170 cm |\n| 54 cm | 170 to 178 cm |';
    expect(await answer(table, 'Which frame size fits a 175 cm rider?')).toBe(
      'According to the documents: Frame size 54 cm, rider height 170 to 178 cm. [1]',
    );
    expect(await answer(table, 'What frame sizes are there for each rider height?')).toBe(
      'According to the documents: Frame size 52 cm, rider height 163 to 170 cm; Frame size 54 cm, rider height 170 to 178 cm. [1]',
    );
  });
});

describe('small helpers', () => {
  it('keeps CSV cells safe for spreadsheets', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a, "b"')).toBe('"a, ""b"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-2')).toBe("'-2");
  });

  it('reads conversation filters and ignores bad values', () => {
    expect(parseQuery({ q: ' refund ', source: 'test', unanswered: 'true', offset: '20', limit: '999' })).toMatchObject({
      q: 'refund',
      source: 'test',
      unansweredOnly: true,
      offset: 20,
      limit: 200,
    });
    expect(parseQuery({ source: 'robot', offset: '-5', days: 'x' })).toMatchObject({
      source: undefined,
      offset: 0,
      since: undefined,
    });
  });

  it('hashes passwords and checks them', async () => {
    const hash = await hashPassword('correct horse');
    expect(hash).toMatch(/^scrypt\$/);
    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('wrong horse', hash)).toBe(false);
    expect(await verifyPassword('x', null)).toBe(false);
    expect(passwordProblem('short')).toContain('at least 10');
    expect(passwordProblem('long enough!')).toBeNull();
  });

  it('accepts only files with prose to quote', () => {
    expect(detectKind('a.md', 'text/markdown')).toBe('text');
    expect(detectKind('README', 'text/plain')).toBe('text');
    expect(() => detectKind('prices.csv', 'text/csv')).toThrow(UnsupportedFileError);
    expect(() => detectKind('app.js', 'text/javascript')).toThrow("can't be added");
  });
});

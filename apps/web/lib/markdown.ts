/**
 * A small, safe reader for the Markdown found in help documents and model answers:
 * headings, paragraphs, bullet and numbered lists, tables, **bold** and `code`.
 * It returns plain data (never HTML), so React escapes every character and a
 * document can't inject markup into the console or the widget.
 */

export type Inline = { kind: 'text' | 'strong' | 'code'; value: string };

export type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; header: string[]; rows: string[][] };

const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s{0,3}[-*+]\s+(.*)$/;
const NUMBERED = /^\s{0,3}\d{1,3}[.)]\s+(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());

/** Splits Markdown text into blocks. Unknown syntax stays as plain text. */
export function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];

  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ').trim() });
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || RULE.test(line)) {
      flush();
      continue;
    }
    const heading = line.match(HEADING);
    if (heading) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] });
      continue;
    }
    if (TABLE_ROW.test(line) && TABLE_RULE.test(lines[i + 1] ?? '')) {
      flush();
      const header = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && TABLE_ROW.test(lines[i])) rows.push(cells(lines[i++]));
      i--;
      blocks.push({ kind: 'table', header, rows });
      continue;
    }
    const bullet = line.match(BULLET);
    const numbered = line.match(NUMBERED);
    if (bullet || numbered) {
      flush();
      const ordered = !bullet;
      const last = blocks[blocks.length - 1];
      const item = (bullet ?? numbered)![1];
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item);
      else blocks.push({ kind: 'list', ordered, items: [item] });
      continue;
    }
    // A wrapped line right under a list item belongs to that item.
    const last = blocks[blocks.length - 1];
    if (!paragraph.length && last?.kind === 'list' && /^\s{2,}\S/.test(line)) {
      last.items[last.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    paragraph.push(line.match(QUOTE)?.[1] ?? line);
  }
  flush();
  return blocks;
}

/** Bold and code spans inside one line; links keep their words and drop the address. */
export function parseInline(text: string): Inline[] {
  const plain = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  const parts: Inline[] = [];
  const pattern = /\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`/g;
  let at = 0;
  for (const match of plain.matchAll(pattern)) {
    if (match.index! > at) parts.push({ kind: 'text', value: plain.slice(at, match.index) });
    if (match[3] !== undefined) parts.push({ kind: 'code', value: match[3] });
    else parts.push({ kind: 'strong', value: match[1] ?? match[2] });
    at = match.index! + match[0].length;
  }
  if (at < plain.length) parts.push({ kind: 'text', value: plain.slice(at) });
  return parts.map((part) => (part.kind === 'text' ? { ...part, value: part.value.replace(/(^|\W)[*_]([^*_]+)[*_](?=\W|$)/g, '$1$2') } : part));
}

/** The words a person reads, with every Markdown marker gone. */
export function plainText(text: string): string {
  return parseInline(text)
    .map((part) => part.value)
    .join('');
}

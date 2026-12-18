import { ConversationMessage, ConversationSummary } from '../store/types';

/**
 * Quotes a CSV cell. Cells that start with = + - @ (or a tab or return) get a leading
 * apostrophe, so a spreadsheet never runs a visitor's text as a formula.
 */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

const HEADER = [
  'conversation_id',
  'from',
  'asked_at',
  'question',
  'answer',
  'answered',
  'sources',
  'feedback',
  'asked_for_person',
  'reply_to',
  'visitor_note',
];

/** One row per question, oldest first within each conversation. */
export function conversationsCsv(rows: { summary: ConversationSummary; messages: ConversationMessage[] }[]): string {
  const lines = [HEADER.join(',')];
  for (const { summary, messages } of rows) {
    for (const m of messages) {
      lines.push(
        [
          summary.id,
          m.source === 'test' ? 'Test' : 'Visitor',
          new Date(m.askedAt).toISOString(),
          m.question,
          m.answer,
          m.found ? 'yes' : 'no',
          m.sources.map((s) => `[${s.n}] ${s.filename} p.${s.page}`).join('; '),
          m.feedback === 'up' ? 'helpful' : m.feedback === 'down' ? 'not helpful' : '',
          m.handoff ? 'yes' : 'no',
          m.handoff?.email ?? '',
          m.handoff?.note ?? '',
        ]
          .map(csvCell)
          .join(','),
      );
    }
  }
  // A byte-order mark so Excel opens the file as UTF-8 (Bangla, accents and so on).
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

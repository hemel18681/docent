/** Small formatting rules shared by the console pages. Pure functions, so they are unit-tested. */

export function formatSize(bytes: number): string {
  if (bytes <= 0) return 'Empty file';
  if (bytes === 1) return '1 byte';
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** "PDF", "Word", "Markdown" or "Text", as the person knows the file. */
export function fileKind(filename: string, mimeType = ''): string {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf' || mimeType === 'application/pdf') return 'PDF';
  if (ext === 'docx' || mimeType.includes('wordprocessingml')) return 'Word';
  if (ext === 'md' || ext === 'markdown' || mimeType === 'text/markdown') return 'Markdown';
  return 'Text';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Short, human times for lists: "Just now", "12 min ago", "3:40 PM" (today),
 * "Yesterday", "Dec 14", or "Dec 14, 2025" for another year.
 */
export function formatWhen(value: string | Date, now: Date = new Date()): string {
  const date = new Date(value);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 2) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    const hours = date.getHours() % 12 || 12;
    return `${hours}:${String(date.getMinutes()).padStart(2, '0')} ${date.getHours() < 12 ? 'AM' : 'PM'}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const day = `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  return date.getFullYear() === now.getFullYear() ? day : `${day}, ${date.getFullYear()}`;
}

/** A time still to come, such as when a lockout ends: "7:05 PM", or "tomorrow at 7:05 PM". */
export function formatUntil(value: string | Date, now: Date = new Date()): string {
  const date = new Date(value);
  const clock = `${date.getHours() % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${date.getHours() < 12 ? 'AM' : 'PM'}`;
  if (date.toDateString() === now.toDateString()) return clock;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (date.toDateString() === tomorrow.toDateString()) return `tomorrow at ${clock}`;
  return `${MONTHS[date.getMonth()]} ${date.getDate()} at ${clock}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "12 documents, all ready" for the side bar, or what still needs a look. */
export function documentsSummary(statuses: string[]): string {
  if (statuses.length === 0) return 'No documents yet';
  const total = plural(statuses.length, 'document');
  const failed = statuses.filter((s) => s === 'failed').length;
  const working = statuses.filter((s) => s === 'queued' || s === 'processing').length;
  if (failed) return `${total}, ${failed} ${failed === 1 ? 'needs' : 'need'} attention`;
  if (working) return `${total}, ${working} being read`;
  return statuses.length === 1 ? '1 document, ready' : `${total}, all ready`;
}

/** The letter shown in the bot's round avatar. */
export const initial = (name: string) => (name.trim()[0] ?? 'D').toUpperCase();

/**
 * "Asked 2 times, last asked 12 min ago", for the questions the bot couldn't answer.
 * Words such as "Just now" and "Yesterday" are lowered to fit mid-sentence.
 */
export function askedLine(count: number, lastAskedAt: string | Date, now: Date = new Date()): string {
  const times = count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`;
  return `Asked ${times}, last asked ${whenPhrase(lastAskedAt, now)}`;
}

/** formatWhen for the middle of a sentence: "just now", "5 min ago", "at 9:05 AM", "yesterday", "on Dec 14". */
export function whenPhrase(value: string | Date, now: Date = new Date()): string {
  const when = formatWhen(value, now);
  if (/^(Just|Yesterday)/.test(when)) return when[0].toLowerCase() + when.slice(1);
  if (/^\d{1,2}:\d{2}/.test(when)) return `at ${when}`;
  if (/^[A-Z][a-z]{2} \d/.test(when)) return `on ${when}`;
  return when;
}

/** Problems found before a file is sent, so the person hears at once and nothing is uploaded. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ADDABLE = ['pdf', 'docx', 'md', 'markdown', 'txt'];

export function uploadProblem(name: string, size: number): string | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (!name.includes('.') || !ADDABLE.includes(ext)) {
    return `${name} can't be added. Use a PDF, Word (.docx), text or Markdown file.`;
  }
  if (size === 0) return `${name} is empty, so there is nothing for the bot to read.`;
  if (size > MAX_UPLOAD_BYTES) {
    return `${name} is ${formatSize(size)}, and files can be up to 10 MB. Split it into smaller files, or save it without pictures.`;
  }
  return null;
}

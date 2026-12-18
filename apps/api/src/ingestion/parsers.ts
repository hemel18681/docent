import { extname } from 'node:path';
import { cleanText } from '../common/text';
import { PageText } from '../store/types';

export type SupportedKind = 'pdf' | 'docx' | 'text';

export class UnsupportedFileError extends Error {}
export class EmptyDocumentError extends Error {}
export class UnreadableDocumentError extends Error {}

const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.markdown']);

/** Decides the parser from the extension first, because browsers send unreliable MIME types. */
export function detectKind(filename: string, mimeType: string): SupportedKind {
  const ext = extname(filename).toLowerCase();
  if (ext === '.pdf' || mimeType === 'application/pdf') return 'pdf';
  if (ext === '.docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    return 'docx';
  }
  if (TEXT_EXTENSIONS.has(ext)) return 'text';
  // A file with no extension may still be plain text or Markdown. Spreadsheets (.csv) and code are not:
  // they have no prose to quote, so answers from them would read badly.
  if (!ext && (mimeType === 'text/plain' || mimeType === 'text/markdown')) return 'text';
  throw new UnsupportedFileError(
    `${filename} can't be added. Docent reads PDF, Word (.docx), Markdown (.md) and text (.txt) files.`,
  );
}

/**
 * Extracts text per page. PDFs keep real page numbers so answers can cite them.
 * Word and text files have no fixed pages, so they come back as one page.
 */
export async function extractPages(buffer: Buffer, filename: string, mimeType: string): Promise<PageText[]> {
  const kind = detectKind(filename, mimeType);
  let pages: PageText[];

  if (kind === 'pdf') {
    // Loaded lazily: pdf-parse pulls in pdf.js, which is large and only needed for PDFs.
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      pages = result.pages.map((page) => ({ page: page.num, text: cleanText(page.text) }));
    } catch (error) {
      // pdf.js errors ("Invalid PDF structure.") mean nothing to the person who uploaded the file.
      throw new UnreadableDocumentError(
        `${filename} couldn't be opened as a PDF. It may be damaged or password-protected. Try saving it as a PDF again.`,
        { cause: error },
      );
    } finally {
      await parser.destroy();
    }
  } else if (kind === 'docx') {
    const mammoth = await import('mammoth');
    try {
      const result = await mammoth.extractRawText({ buffer });
      pages = [{ page: 1, text: cleanText(result.value) }];
    } catch (error) {
      throw new UnreadableDocumentError(
        `${filename} couldn't be opened as a Word file. Open it in Word and save it as .docx again.`,
        { cause: error },
      );
    }
  } else {
    pages = [{ page: 1, text: cleanText(buffer.toString('utf8')) }];
  }

  const withText = pages.filter((page) => page.text.length > 0);
  if (withText.length === 0) {
    throw new EmptyDocumentError(
      kind === 'pdf'
        ? `${filename} has no text to read. It may be a scanned PDF, which needs OCR (planned for a later milestone).`
        : `${filename} is empty`,
    );
  }
  return withText;
}

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { IngestionService } from '../src/ingestion/ingestion.service';
import { configureApp } from '../src/setup';

export async function createTestApp(env: Record<string, string> = {}) {
  const config = loadConfig({ AI_PROVIDER: 'fake', VECTOR_STORE: 'memory', ADMIN_TOKEN: 'test-token', ...env });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
  const app: INestApplication = moduleRef.createNestApplication({ logger: false });
  configureApp(app, config);
  await app.init();
  const ingestion = app.get(IngestionService);
  return { app, config, ingestion };
}

/** Makes a real multi-page PDF in memory, so tests cover the PDF parser and page numbers. */
export async function makePdf(pages: string[][]): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = pdf.addPage([595, 842]);
    lines.forEach((line, index) => page.drawText(line, { x: 50, y: 780 - index * 18, size: 12, font }));
  }
  return Buffer.from(await pdf.save());
}

export interface SseEvent {
  event: string;
  data: any;
}

/** Calls the chat endpoint and parses the whole SSE response. */
export async function ask(
  app: INestApplication,
  message: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  const response = await request(app.getHttpServer())
    .post('/api/chat')
    .set(headers)
    .send({ message, ...extra })
    .buffer(true)
    .parse((res, done) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (piece: string) => (text += piece));
      res.on('end', () => done(null, text));
    });
  const events: SseEvent[] = String(response.body)
    .split('\n\n')
    .filter(Boolean)
    .map((block) => {
      const event = block.match(/^event: (.+)$/m)?.[1] ?? 'message';
      const data = JSON.parse(block.match(/^data: (.+)$/m)?.[1] ?? 'null');
      return { event, data };
    });
  const answer = events
    .filter((e) => e.event === 'token')
    .map((e) => e.data.text)
    .join('');
  return { response, events, answer };
}

export const auth = { Authorization: 'Bearer test-token' };

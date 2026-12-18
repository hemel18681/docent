import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { IngestionService } from '../src/ingestion/ingestion.service';
import { ask, auth, createTestApp, makePdf } from './helpers';

/**
 * Same flow as the end-to-end test, against real Postgres + pgvector.
 * Runs only when TEST_DATABASE_URL is set, for example:
 *   docker compose up -d db
 *   TEST_DATABASE_URL=postgres://docent:docent@localhost:5432/docent npm run test:pg
 */
const url = process.env.TEST_DATABASE_URL;
const describeIfDb = url ? describe : describe.skip;

describeIfDb('Postgres + pgvector store', () => {
  let app: INestApplication;
  let ingestion: IngestionService;
  // A fresh bot id per run keeps runs apart without wiping the database.
  const botId = `test-${randomUUID()}`;

  beforeAll(async () => {
    ({ app, ingestion } = await createTestApp({ VECTOR_STORE: 'postgres', DATABASE_URL: url!, BOT_ID: botId }));
  });

  afterAll(async () => {
    if (!app) return;
    const list = await request(app.getHttpServer()).get('/api/documents').set(auth);
    for (const doc of list.body.documents ?? []) {
      await request(app.getHttpServer()).delete(`/api/documents/${doc.id}`).set(auth);
    }
    await app.close();
  });

  it('indexes, searches with vectors and full-text, answers, and deletes', async () => {
    const server = app.getHttpServer();
    const pdf = await makePdf([
      ['Warranty.', 'Frames have a lifetime warranty for the first owner.'],
      ['Returns.', 'Unused bikes can be returned within 30 days for a full refund.', 'Order code NW-5521 ships free.'],
    ]);
    const upload = await request(server)
      .post('/api/documents')
      .set(auth)
      .attach('files', pdf, { filename: 'policies.pdf', contentType: 'application/pdf' })
      .expect(201);
    const id = upload.body.documents[0].id;
    await ingestion.idle();

    const doc = await request(server).get(`/api/documents/${id}`).set(auth).expect(200);
    expect(doc.body).toMatchObject({ status: 'ready', pageCount: 2 });

    // An exact code is the case keyword search exists for.
    const code = await request(server).get('/api/search').query({ q: 'NW-5521' }).set(auth).expect(200);
    expect(code.body[0]).toMatchObject({ page: 2 });
    expect(code.body[0].foundBy).toContain('keyword');

    const { events, answer } = await ask(app, 'Can I return a bike for a refund?');
    expect(events[0].data.sources[0]).toMatchObject({ filename: 'policies.pdf', page: 2 });
    expect(answer).toContain('30 days');
    expect(events[events.length - 1].data.found).toBe(true);

    const conversationId = randomUUID();
    await ask(app, 'Do you sell skateboards?', { conversationId });
    await ask(app, 'do you sell  skateboards', { conversationId });
    const list = await request(server).get('/api/documents').set(auth).expect(200);
    expect(list.body.unanswered).toEqual([
      expect.objectContaining({ question: expect.stringMatching(/skateboards/i), count: 2 }),
    ]);

    const convos = await request(server).get('/api/conversations').set(auth).expect(200);
    expect(convos.body.conversations.find((c: any) => c.id === conversationId)).toMatchObject({
      turnCount: 2,
      unansweredCount: 2,
    });
    const detail = await request(server).get(`/api/conversations/${conversationId}`).set(auth).expect(200);
    expect(detail.body.messages.map((m: any) => m.found)).toEqual([false, false]);
    await request(server).get(`/api/conversations/${randomUUID()}`).set(auth).expect(404);

    const settings = await request(server)
      .put('/api/settings')
      .set(auth)
      .send({ name: 'PG bot', accentColor: '#123456', tone: 'detailed', notFound: 'say-so', allowedDomains: ['pg.example'] })
      .expect(200);
    expect(settings.body.name).toBe('PG bot');
    expect((await request(server).get('/api/widget/config').expect(200)).body).toMatchObject({
      name: 'PG bot',
      allowedDomains: ['pg.example'],
    });

    await request(server).post(`/api/documents/${id}/reindex`).set(auth).expect(201);
    await ingestion.idle();
    expect((await request(server).get(`/api/documents/${id}`).set(auth)).body.chunkCount).toBe(doc.body.chunkCount);

    await request(server).delete(`/api/documents/${id}`).set(auth).expect(204);
    const after = await request(server).get('/api/search').query({ q: 'refund' }).set(auth).expect(200);
    expect(after.body).toEqual([]);
  });
});

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { IngestionService } from '../src/ingestion/ingestion.service';
import { ask, auth, createTestApp, makePdf } from './helpers';

/**
 * Runs the whole API in memory with the offline fake models:
 * upload → index → search → streamed answer with citations → delete.
 */
describe('API end to end (memory store, fake models)', () => {
  let app: INestApplication;
  let ingestion: IngestionService;

  beforeAll(async () => {
    ({ app, ingestion } = await createTestApp());
  });

  afterAll(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer();

  it('reports health without secrets', async () => {
    const res = await request(server()).get('/api/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', store: 'memory', provider: 'fake' });
    expect(JSON.stringify(res.body)).not.toContain('test-token');
  });

  it('refuses document access without the admin token', async () => {
    await request(server()).get('/api/documents').expect(401);
    await request(server()).get('/api/documents').set({ Authorization: 'Bearer wrong' }).expect(401);
  });

  it('rejects unsupported files and empty uploads', async () => {
    await request(server()).post('/api/documents').set(auth).expect(400);
    const res = await request(server())
      .post('/api/documents')
      .set(auth)
      .attach('files', Buffer.from('MZ binary'), 'tool.exe')
      .expect(400);
    expect(res.body.message.join(' ')).toContain("tool.exe can't be added");
  });

  it('rejects spreadsheets and code, which have no prose to quote', async () => {
    const res = await request(server())
      .post('/api/documents')
      .set(auth)
      .attach('files', Buffer.from('a,b\n1,2'), { filename: 'prices.csv', contentType: 'text/csv' })
      .expect(400);
    expect(res.body.rejected[0]).toMatchObject({ filename: 'prices.csv' });
  });

  it('adds the good files of a mixed upload and lists the bad ones with a reason', async () => {
    const res = await request(server())
      .post('/api/documents')
      .set(auth)
      .attach('files', Buffer.from('Gift cards never expire.'), 'gift-cards.txt')
      .attach('files', Buffer.from('MZ'), 'setup.exe')
      .expect(201);
    expect(res.body.documents.map((d: any) => d.filename)).toEqual(['gift-cards.txt']);
    expect(res.body.rejected).toEqual([expect.objectContaining({ filename: 'setup.exe' })]);
    await ingestion.idle();
    await request(server()).delete(`/api/documents/${res.body.documents[0].id}`).set(auth).expect(204);
  });

  let pdfId: string;

  it('indexes a PDF and a Markdown file with page numbers', async () => {
    const pdf = await makePdf([
      ['Northwind Cycles warranty.', 'Frames have a lifetime warranty for the first owner.'],
      ['Returns policy.', 'Unused bikes can be returned within 30 days for a full refund.'],
    ]);
    const res = await request(server())
      .post('/api/documents')
      .set(auth)
      .attach('files', pdf, { filename: 'policies.pdf', contentType: 'application/pdf' })
      .attach('files', Buffer.from('# Sizing\n\nA 54 cm frame fits riders from 170 to 178 cm tall.'), 'sizing.md')
      .expect(201);
    expect(res.body.documents).toHaveLength(2);
    expect(res.body.documents[0].status).toBe('queued');
    pdfId = res.body.documents[0].id;

    await ingestion.idle();

    const list = await request(server()).get('/api/documents').set(auth).expect(200);
    const byName = Object.fromEntries(list.body.documents.map((d: any) => [d.filename, d]));
    expect(byName['policies.pdf']).toMatchObject({ status: 'ready', pageCount: 2 });
    expect(byName['sizing.md']).toMatchObject({ status: 'ready', pageCount: 1 });
    expect(byName['policies.pdf'].chunkCount).toBeGreaterThanOrEqual(2);
  });

  it('finds the right passage with hybrid search', async () => {
    const res = await request(server()).get('/api/search').query({ q: 'return refund days' }).set(auth).expect(200);
    expect(res.body[0]).toMatchObject({ filename: 'policies.pdf', page: 2 });
    expect(res.body[0].text).toContain('30 days');
  });

  it('streams sources first, then the answer with a citation', async () => {
    const { response, events, answer } = await ask(app, 'Can I return a bike for a refund?');
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(events[0].event).toBe('sources');
    expect(events[0].data.sources[0]).toMatchObject({ n: 1, filename: 'policies.pdf', page: 2 });
    expect(answer).toContain('30 days');
    expect(answer).toContain('[1]');
    const done = events[events.length - 1];
    expect(done.event).toBe('done');
    expect(done.data).toMatchObject({ found: true, cited: [1] });
    expect(done.data.conversationId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('says it does not know, without calling the model, when nothing matches', async () => {
    const { events, answer } = await ask(app, 'Quantum entanglement?');
    expect(events[0].data.sources).toEqual([]);
    expect(answer).toContain("couldn't find that");
    expect(events[events.length - 1].data).toMatchObject({ found: false });

    const list = await request(server()).get('/api/documents').set(auth).expect(200);
    expect(list.body.unanswered[0]).toMatchObject({ question: 'Quantum entanglement?', count: 1 });
  });

  it('validates the chat request', async () => {
    await request(server()).post('/api/chat').send({}).expect(400);
    await request(server()).post('/api/chat').send({ message: 'x'.repeat(2001) }).expect(400);
  });

  it('marks a scanned (text-less) PDF as failed with a clear reason', async () => {
    const empty = await makePdf([[]]);
    const res = await request(server())
      .post('/api/documents')
      .set(auth)
      .attach('files', empty, { filename: 'scan.pdf', contentType: 'application/pdf' })
      .expect(201);
    await ingestion.idle();
    const doc = await request(server()).get(`/api/documents/${res.body.documents[0].id}`).set(auth).expect(200);
    expect(doc.body.status).toBe('failed');
    expect(doc.body.error).toContain('scanned PDF');
  });

  it('re-indexes from saved text and deletes a document', async () => {
    await request(server()).post(`/api/documents/${pdfId}/reindex`).set(auth).expect(201);
    await ingestion.idle();
    const doc = await request(server()).get(`/api/documents/${pdfId}`).set(auth).expect(200);
    expect(doc.body.status).toBe('ready');

    await request(server()).delete(`/api/documents/${pdfId}`).set(auth).expect(204);
    await request(server()).get(`/api/documents/${pdfId}`).set(auth).expect(404);
    const search = await request(server()).get('/api/search').query({ q: 'refund' }).set(auth).expect(200);
    expect(search.body.every((hit: any) => hit.filename !== 'policies.pdf')).toBe(true);
  });

  it('warns about a file with the same name, then replaces it once the new copy is ready', async () => {
    const first = await request(server())
      .post('/api/documents')
      .set(auth)
      .attach('files', Buffer.from('Shipping takes 3 days.'), 'shipping.md')
      .expect(201);
    await ingestion.idle();
    const oldId = first.body.documents[0].id;

    const again = await request(server())
      .post('/api/documents')
      .set(auth)
      .attach('files', Buffer.from('Shipping takes 2 days.'), 'shipping.md')
      .expect(409);
    expect(again.body).toMatchObject({ duplicateOf: oldId });

    const replaced = await request(server())
      .post('/api/documents?onDuplicate=replace')
      .set(auth)
      .attach('files', Buffer.from('Shipping takes 2 days.'), 'shipping.md')
      .expect(201);
    await ingestion.idle();
    await request(server()).get(`/api/documents/${oldId}`).set(auth).expect(404);

    const viewer = await request(server())
      .get(`/api/documents/${replaced.body.documents[0].id}/passages`)
      .set(auth)
      .expect(200);
    expect(viewer.body.document.filename).toBe('shipping.md');
    expect(viewer.body.passages).toEqual([{ id: expect.any(String), ordinal: 0, page: 1, text: 'Shipping takes 2 days.' }]);

    const kept = await request(server())
      .post('/api/documents?onDuplicate=keep')
      .set(auth)
      .attach('files', Buffer.from('Shipping takes 2 days.'), 'shipping.md')
      .expect(201);
    await ingestion.idle();
    const list = await request(server()).get('/api/documents').set(auth).expect(200);
    expect(list.body.documents.filter((d: any) => d.filename === 'shipping.md')).toHaveLength(2);
    for (const doc of list.body.documents.filter((d: any) => d.filename === 'shipping.md')) {
      await request(server()).delete(`/api/documents/${doc.id}`).set(auth).expect(204);
    }
    expect(kept.body.documents).toHaveLength(1);
  });

  it('says the size limit in plain words when a file is too large', async () => {
    const big = Buffer.alloc(10 * 1024 * 1024 + 10, 'a');
    const res = await request(server()).post('/api/documents').set(auth).attach('files', big, 'huge.txt').expect(413);
    expect(res.body.message).toContain('larger than 10 MB');
  });

  it('rejects a malformed id', async () => {
    await request(server()).get('/api/documents/not-a-uuid').set(auth).expect(400);
  });
});

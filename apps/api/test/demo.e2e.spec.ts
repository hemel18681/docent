import { INestApplication } from '@nestjs/common';
import { resolve } from 'node:path';
import request from 'supertest';
import { IngestionService } from '../src/ingestion/ingestion.service';
import { ask, auth, createTestApp } from './helpers';

const DEMO = {
  DEMO_SEED: 'true',
  DEMO_DOCS_DIR: resolve(__dirname, '../../../sample-docs'),
  DEMO_VIEWER_EMAIL: 'Viewer@Docent.Demo',
  DEMO_VIEWER_PASSWORD: 'docent-demo-1',
};
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** The public demo: sample documents on a fresh start, and a shared read-only sign-in. */
describe('Public demo', () => {
  let app: INestApplication;
  const server = () => app.getHttpServer();
  const signIn = (email: string, password: string) =>
    request(server()).post('/api/auth/sign-in').send({ email, password });

  beforeEach(async () => {
    ({ app } = await createTestApp(DEMO));
    await app.get(IngestionService).idle();
  });
  afterEach(() => app.close());

  it('indexes the sample documents and answers from them', async () => {
    const docs = (await request(server()).get('/api/documents').set(auth).expect(200)).body;
    const list = Array.isArray(docs) ? docs : docs.documents;
    expect(list.map((d: { filename: string }) => d.filename).sort()).toEqual(['returns.md', 'sizing.md', 'warranty.md']);
    expect(list.every((d: { status: string }) => d.status === 'ready')).toBe(true);
    const { events } = await ask(app, 'How long do I have to return a bike?');
    expect(events.some((e) => e.event === 'sources')).toBe(true);
  });

  it('keeps the owner account and adds a viewer that can look but not change anything', async () => {
    await signIn('owner@docent.local', 'test-token').expect(200);
    const token = (await signIn('viewer@docent.demo', 'docent-demo-1').expect(200)).body.token;
    await request(server()).get('/api/documents').set(bearer(token)).expect(200);
    await request(server()).post('/api/documents').set(bearer(token)).expect(403);
    await request(server())
      .post('/api/auth/password')
      .set(bearer(token))
      .send({ current: 'docent-demo-1', next: 'someone-elses-password' })
      .expect(409);
  });

  it('never locks the shared demo account', async () => {
    for (let i = 0; i < 12; i++) await signIn('viewer@docent.demo', 'wrong-password').expect(401);
    await signIn('viewer@docent.demo', 'docent-demo-1').expect(200);
  });
});

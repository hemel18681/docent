import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { IngestionService } from '../src/ingestion/ingestion.service';
import { ask, auth, createTestApp } from './helpers';

const validSettings = {
  name: 'Northwind Cycles help',
  accentColor: '#1D6B62',
  welcomeMessage: 'Hi, ask me about returns, warranty or sizing.',
  suggestedQuestions: ['How long is the warranty?', '  ', 'Can I return a bike?'],
  tone: 'formal',
  notFound: 'say-so-with-email',
  supportEmail: 'help@northwind.example',
  extraInstruction: 'Use metric units.',
  allowedDomains: ['https://www.Northwind.example/help', 'northwind.example', 'localhost:3000'],
};

/** The console screens beyond documents: sign-in, branding and embed, conversations, rate limit. */
describe('Console API (memory store, fake models)', () => {
  let app: INestApplication;
  let ingestion: IngestionService;
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    ({ app, ingestion } = await createTestApp({ CHAT_RATE_LIMIT_PER_MINUTE: '0' }));
    await request(server())
      .post('/api/documents')
      .set(auth)
      .attach('files', Buffer.from('# Warranty\n\nFrames have a lifetime warranty for the first owner.'), 'warranty.md')
      .expect(201);
    await ingestion.idle();
  });

  afterAll(() => app.close());

  it('checks the sign-in password', async () => {
    await request(server()).get('/api/auth/check').expect(401);
    await request(server()).get('/api/auth/check').set({ Authorization: 'Bearer nope' }).expect(401);
    const res = await request(server()).get('/api/auth/check').set(auth).expect(200);
    expect(res.body).toMatchObject({ ok: true, open: false, account: { role: 'owner' } });
  });

  it('starts with default settings from the environment', async () => {
    await request(server()).get('/api/settings').expect(401);
    const res = await request(server()).get('/api/settings').set(auth).expect(200);
    expect(res.body).toMatchObject({ name: 'Docs assistant', tone: 'friendly', notFound: 'say-so', allowedDomains: [] });
  });

  it('rejects bad settings with every problem listed', async () => {
    const res = await request(server())
      .put('/api/settings')
      .set(auth)
      .send({ ...validSettings, name: '', accentColor: 'teal', tone: 'pirate', allowedDomains: ['not a site'] })
      .expect(400);
    // Plain words, keyed by field, so the form can show each one under its own field.
    expect(res.body.fields).toEqual({
      name: expect.stringContaining('Give the bot a name'),
      accentColor: 'Pick a colour, or type one like #1d6b62.',
      tone: 'Choose how the bot should sound.',
      allowedDomains: expect.stringContaining('"not a site" is not a website address'),
    });
    expect(res.body.message).toHaveLength(4);
  });

  it('saves settings, cleaning up colours, questions and website addresses', async () => {
    await request(server()).put('/api/settings').send(validSettings).expect(401);
    const res = await request(server()).put('/api/settings').set(auth).send(validSettings).expect(200);
    expect(res.body).toMatchObject({
      accentColor: '#1d6b62',
      suggestedQuestions: ['How long is the warranty?', 'Can I return a bike?'],
      allowedDomains: ['www.northwind.example', 'northwind.example', 'localhost'],
    });
    const again = await request(server()).get('/api/settings').set(auth).expect(200);
    expect(again.body.name).toBe('Northwind Cycles help');
  });

  it('shares only public settings with the widget, without a password', async () => {
    const res = await request(server()).get('/api/widget/config').expect(200);
    expect(res.body).toEqual({
      name: 'Northwind Cycles help',
      accentColor: '#1d6b62',
      welcomeMessage: validSettings.welcomeMessage,
      suggestedQuestions: ['How long is the warranty?', 'Can I return a bike?'],
      allowedDomains: ['www.northwind.example', 'northwind.example', 'localhost'],
    });
    expect(res.body).not.toHaveProperty('supportEmail');
    expect(res.body).not.toHaveProperty('extraInstruction');
  });

  it('adds the support email to the not-found answer when chosen', async () => {
    const { answer } = await ask(app, 'Quantum entanglement?');
    expect(answer).toContain("couldn't find that");
    expect(answer).toContain('help@northwind.example');
  });

  it('logs conversations and groups repeated unanswered questions', async () => {
    const conversationId = '6f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f';
    await ask(app, 'How long is the frame warranty?', { conversationId });
    await ask(app, 'Do you deliver to Sylhet?', { conversationId });
    await ask(app, 'do you deliver to   sylhet ', {});

    const list = await request(server()).get('/api/conversations').set(auth).expect(200);
    const convo = list.body.conversations.find((c: any) => c.id === conversationId);
    expect(convo).toMatchObject({
      turnCount: 2,
      unansweredCount: 1,
      firstQuestion: 'How long is the frame warranty?',
      source: 'visitor',
    });
    expect(list.body.total).toBeGreaterThanOrEqual(2);

    const detail = await request(server()).get(`/api/conversations/${conversationId}`).set(auth).expect(200);
    expect(detail.body.messages).toHaveLength(2);
    expect(detail.body.messages[0]).toMatchObject({
      found: true,
      sourceCount: 1,
      // The cited passage is kept with the answer, so the transcript's [1] still opens it later.
      sources: [expect.objectContaining({ n: 1, filename: 'warranty.md', page: 1 })],
    });
    const first = await ask(app, 'How long is the frame warranty?');
    expect(first.events[0].data.sources[0].foundBy.length).toBeGreaterThan(0);
    expect(detail.body.messages[0].answer).toContain('lifetime');
    expect(detail.body.messages[1]).toMatchObject({ found: false, sourceCount: 0 });

    await request(server()).get('/api/conversations/6f1c2b8e-1d2a-4c3b-9e8f-000000000000').set(auth).expect(404);
    await request(server()).get('/api/conversations').expect(401);

    const docs = await request(server()).get('/api/documents').set(auth).expect(200);
    const sylhet = docs.body.unanswered.find((u: any) => u.question.toLowerCase().includes('sylhet'));
    expect(sylhet.count).toBe(2);
    expect(new Date(sylhet.lastAskedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('allows PUT from the console in CORS', async () => {
    const res = await request(server())
      .options('/api/settings')
      .set({ Origin: 'http://localhost:3000', 'Access-Control-Request-Method': 'PUT' })
      .expect(204);
    expect(res.headers['access-control-allow-methods']).toContain('PUT');
  });
});

describe('Chat rate limit', () => {
  let app: INestApplication;
  beforeAll(async () => {
    ({ app } = await createTestApp({ CHAT_RATE_LIMIT_PER_MINUTE: '2' }));
  });
  afterAll(() => app.close());

  it('answers with 429 and Retry-After once a visitor asks too often', async () => {
    await ask(app, 'one');
    await ask(app, 'two');
    const res = await request(app.getHttpServer()).post('/api/chat').send({ message: 'three' }).expect(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(res.body.message).toContain('Too many questions');
  });
});

describe('Open console (no ADMIN_TOKEN)', () => {
  it('tells the sign-in page that no password is needed', async () => {
    const { app } = await createTestApp({ ADMIN_TOKEN: '' });
    const res = await request(app.getHttpServer()).get('/api/auth/check').expect(200);
    expect(res.body).toMatchObject({ ok: true, open: true });
    await app.close();
  });
});

describe('Conversation log tools and visitor feedback', () => {
  let app: INestApplication;
  let ingestion: IngestionService;
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    ({ app, ingestion } = await createTestApp({ CHAT_RATE_LIMIT_PER_MINUTE: '0' }));
  });
  afterAll(() => app.close());

  it('does not log "not found" as a gap while the bot has no documents yet', async () => {
    const { events } = await ask(app, 'Where is my order?');
    expect(events[events.length - 1].data).toMatchObject({ found: false, noDocuments: true, turnId: null });
    const docs = await request(server()).get('/api/documents').set(auth).expect(200);
    expect(docs.body.unanswered).toEqual([]);
  });

  it('marks chat-test questions as Test, and filters, searches, pages, exports and deletes', async () => {
    await request(server())
      .post('/api/documents')
      .set(auth)
      .attach('files', Buffer.from('## Returns\n\n- Unused bikes can be returned within 30 days.\n- Refunds take 5 days.'), 'returns.md')
      .expect(201);
    await ingestion.idle();

    // The fake models match words, not meanings, so the question shares words with the document.
    const test = await ask(app, 'Can unused bikes be returned?', { source: 'test' }, auth);
    // Without a sign-in, "test" is ignored: anyone could send it.
    const spoofed = await ask(app, 'Quantum entanglement?', { source: 'test' });
    const visitor = await ask(app, 'How long do refunds take?');

    const all = await request(server()).get('/api/conversations').set(auth).expect(200);
    expect(all.body.total).toBe(3);
    const only = (q: string) => request(server()).get(`/api/conversations?${q}`).set(auth).expect(200);
    const testId = test.events.at(-1)!.data.conversationId;
    expect((await only('source=test')).body.conversations.map((c: any) => c.id)).toEqual([testId]);
    expect((await only('unanswered=true')).body.conversations.map((c: any) => c.firstQuestion)).toEqual(
      ['Quantum entanglement?'],
    );
    expect((await only('q=refunds%20take')).body.conversations[0].firstQuestion).toBe('How long do refunds take?');
    const page = (await only('limit=2&offset=2')).body;
    expect(page).toMatchObject({ total: 3, offset: 2, limit: 2 });
    expect(page.conversations).toHaveLength(1);

    // The answer quotes a list item as plain prose, with no Markdown markers.
    expect(visitor.answer).toContain('Refunds take 5 days. [1]');
    expect(visitor.answer).not.toMatch(/[#*]|- /);

    const done = visitor.events.at(-1)!.data;
    await request(server())
      .post('/api/chat/feedback')
      .send({ conversationId: done.conversationId, turnId: done.turnId, feedback: 'down' })
      .expect(204);
    await request(server())
      .post('/api/chat/handoff')
      .send({ conversationId: done.conversationId, turnId: done.turnId, email: 'not-an-email' })
      .expect(400);
    await request(server())
      .post('/api/chat/handoff')
      .send({ conversationId: done.conversationId, turnId: done.turnId, email: 'rima@example.com', note: 'Card was charged twice' })
      .expect(204);
    await request(server())
      .post('/api/chat/feedback')
      .send({ conversationId: done.conversationId, turnId: '6f1c2b8e-1d2a-4c3b-9e8f-000000000000', feedback: 'up' })
      .expect(404);

    const detail = await request(server()).get(`/api/conversations/${done.conversationId}`).set(auth).expect(200);
    expect(detail.body.messages[0]).toMatchObject({
      feedback: 'down',
      handoff: { email: 'rima@example.com', note: 'Card was charged twice' },
    });
    const summary = (await only('q=refunds')).body.conversations[0];
    expect(summary).toMatchObject({ notHelpfulCount: 1, handoff: true });

    const csv = await request(server()).get('/api/conversations/export.csv').set(auth).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('rima@example.com');
    expect(csv.text).toContain('not helpful');

    const removed = await request(server())
      .post('/api/conversations/delete')
      .set(auth)
      .send({ ids: [spoofed.events.at(-1)!.data.conversationId] })
      .expect(200);
    expect(removed.body.removed).toBe(1);
    expect((await only('')).body.total).toBe(2);
  });
});

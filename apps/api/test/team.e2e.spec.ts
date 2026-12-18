import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { auth, createTestApp } from './helpers';

const OWNER = 'owner@docent.local';
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Team logins: owner made from ADMIN_TOKEN, invites, roles and a lockout per account (not per network). */
describe('Sign-in and team', () => {
  let app: INestApplication;
  const server = () => app.getHttpServer();

  beforeEach(async () => {
    ({ app } = await createTestApp());
  });
  afterEach(() => app.close());

  const signIn = (email: string, password: string) =>
    request(server()).post('/api/auth/sign-in').send({ email, password });

  it('makes the owner on first start, with ADMIN_TOKEN as the first password', async () => {
    const res = await signIn(OWNER, 'test-token').expect(200);
    expect(res.body.account).toMatchObject({ email: OWNER, role: 'owner', status: 'active' });
    expect(res.body.account).not.toHaveProperty('passwordHash');
    const check = await request(server()).get('/api/auth/check').set(bearer(res.body.token)).expect(200);
    expect(check.body.account).toMatchObject({ email: OWNER, role: 'owner' });

    await request(server()).post('/api/auth/sign-out').set(bearer(res.body.token)).expect(204);
    await request(server()).get('/api/auth/check').set(bearer(res.body.token)).expect(401);
  });

  it('locks only the account after 10 wrong passwords, and a signed-in owner is never blocked', async () => {
    const owner = (await signIn(OWNER, 'test-token').expect(200)).body.token;
    const invite = await request(server())
      .post('/api/team')
      .set(auth)
      .send({ email: 'rafi@shop.example', name: 'Rafi', role: 'editor' })
      .expect(201);
    await request(server())
      .post(`/api/auth/invite/${invite.body.inviteToken}`)
      .send({ password: 'rafi-password-1' })
      .expect(200);

    const statuses: number[] = [];
    let last: request.Response | undefined;
    for (let i = 0; i < 10; i++) {
      last = await signIn('rafi@shop.example', `guess-${i}`);
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 9).every((s) => s === 401)).toBe(true);
    expect(statuses[9]).toBe(423);
    expect(last!.body.lockedUntil).toBeTruthy();

    // Even the right password waits while the account is locked...
    const locked = await signIn('rafi@shop.example', 'rafi-password-1').expect(423);
    expect(locked.body.message).toContain('locked');
    // ...but the owner, on the same network, still works and can unlock it.
    await request(server()).get('/api/documents').set(bearer(owner)).expect(200);
    await signIn(OWNER, 'test-token').expect(200);
    const team = await request(server()).get('/api/team').set(bearer(owner)).expect(200);
    const rafi = team.body.accounts.find((a: any) => a.email === 'rafi@shop.example');
    expect(rafi.status).toBe('locked');
    await request(server()).post(`/api/team/${rafi.id}/unlock`).set(bearer(owner)).expect(200);
    await signIn('rafi@shop.example', 'rafi-password-1').expect(200);
  });

  it('says how many tries are left near the limit', async () => {
    let res: request.Response | undefined;
    for (let i = 0; i < 6; i++) res = await signIn(OWNER, `nope-${i}`);
    expect(res!.status).toBe(401);
    expect(res!.body.triesLeft).toBe(4);
    expect(res!.body.message).toContain('4 tries left');
    // An unknown email gives the same answer, so it does not reveal who has an account.
    const unknown = await signIn('nobody@shop.example', 'whatever').expect(401);
    expect(unknown.body.message).toContain('That email or password is not right');
  });

  it('invites by link, and limits what viewers and editors can do', async () => {
    const res = await request(server())
      .post('/api/team')
      .set(auth)
      .send({ email: 'Mina@Shop.example', name: 'Mina', role: 'viewer' })
      .expect(201);
    expect(res.body.account).toMatchObject({ email: 'mina@shop.example', status: 'invited' });
    const link = res.body.inviteToken;

    expect((await request(server()).get(`/api/auth/invite/${link}`).expect(200)).body).toMatchObject({
      email: 'mina@shop.example',
      name: 'Mina',
    });
    const short = await request(server()).post(`/api/auth/invite/${link}`).send({ password: 'short' }).expect(400);
    expect(short.body.fields.password).toContain('at least 10');
    const accepted = await request(server())
      .post(`/api/auth/invite/${link}`)
      .send({ password: 'mina-password' })
      .expect(200);
    await request(server()).get(`/api/auth/invite/${link}`).expect(404);

    const mina = bearer(accepted.body.token);
    await request(server()).get('/api/settings').set(mina).expect(200);
    const blocked = await request(server()).put('/api/settings').set(mina).send({}).expect(403);
    expect(blocked.body.message).toContain('look but not change');
    await request(server()).get('/api/team').set(mina).expect(403);

    const dup = await request(server())
      .post('/api/team')
      .set(auth)
      .send({ email: 'mina@shop.example', role: 'editor' })
      .expect(409);
    expect(dup.body.fields.email).toContain('already on the team');
    const bad = await request(server()).post('/api/team').set(auth).send({ email: 'nope', role: 'boss' }).expect(400);
    expect(Object.keys(bad.body.fields).sort()).toEqual(['email', 'role']);

    // A role change signs the person out, so the new role applies at once.
    await request(server()).patch(`/api/team/${accepted.body.account.id}`).set(auth).send({ role: 'editor' }).expect(200);
    await request(server()).get('/api/settings').set(mina).expect(401);
  });

  it('keeps at least one owner, and a reset link replaces the old password', async () => {
    const team = await request(server()).get('/api/team').set(auth).expect(200);
    const owner = team.body.accounts[0];
    const ownerToken = (await signIn(OWNER, 'test-token').expect(200)).body.token;
    await request(server()).delete(`/api/team/${owner.id}`).set(bearer(ownerToken)).expect(409);
    await request(server()).patch(`/api/team/${owner.id}`).set(auth).send({ role: 'viewer' }).expect(409);

    const invite = await request(server()).post('/api/team').set(auth).send({ email: 'a@b.example', role: 'editor' });
    await request(server()).post(`/api/auth/invite/${invite.body.inviteToken}`).send({ password: 'first-password' });
    const reset = await request(server()).post(`/api/team/${invite.body.account.id}/reset`).set(auth).expect(200);
    await signIn('a@b.example', 'first-password').expect(401);
    await request(server())
      .post(`/api/auth/invite/${reset.body.inviteToken}`)
      .send({ password: 'second-password' })
      .expect(200);
    await signIn('a@b.example', 'second-password').expect(200);
    await request(server()).delete(`/api/team/${invite.body.account.id}`).set(auth).expect(204);
    await signIn('a@b.example', 'second-password').expect(401);
  });

  it('lets a person change their own password', async () => {
    const token = (await signIn(OWNER, 'test-token').expect(200)).body.token;
    await request(server())
      .post('/api/auth/password')
      .set(bearer(token))
      .send({ current: 'wrong', next: 'a-new-password' })
      .expect(401);
    await request(server())
      .post('/api/auth/password')
      .set(bearer(token))
      .send({ current: 'test-token', next: 'a-new-password' })
      .expect(204);
    await signIn(OWNER, 'a-new-password').expect(200);
  });
});

import { randomUUID } from 'node:crypto';
import { expect } from 'chai';
import pino from 'pino';
import request from 'supertest';
import { createApp } from '../../server/app.js';
import { createPool, createStore, migrate } from '../../server/store.js';
import { hashToken } from '../../server/services.js';

const headers = { 'X-Notes-Client': 'web' };

describe('Real MySQL HTTP integration', function () {
  this.timeout(15_000);
  let pool;
  let store;
  let app;
  const emails = [];

  before(async () => {
    if (!process.env.TEST_DATABASE_URL) throw new Error('Set TEST_DATABASE_URL to a dedicated MySQL test database.');
    pool = createPool(process.env.TEST_DATABASE_URL);
    await migrate(pool);
    await migrate(pool);
    store = createStore(pool);
    app = createApp({ store, logger: pino({ level: 'silent' }) });
  });

  after(async () => {
    if (!pool) return;
    try {
      for (const email of emails) await pool.execute('DELETE FROM users WHERE email = ?', [email]);
    } finally {
      await pool.end();
    }
  });

  async function register() {
    const agent = request.agent(app);
    const email = randomUUID() + '@example.test';
    emails.push(email);
    const credentials = { name: 'MySQL Tester', email, password: 'correct horse battery' };
    const response = await agent.post('/api/auth/signup').set(headers).send(credentials).expect(201);
    return { agent, credentials, user: response.body.user, cookie: response.headers['set-cookie'][0].split(';')[0] };
  }

  it('persists rich text and private notes across clients and server recreation', async () => {
    await request(app).get('/api/health').expect(200, { status: 'ok' });
    const owner = await register();
    const other = await register();
    const original = { title: 'First', content: '<p><strong>Text</strong></p>' };
    const created = (await owner.agent.post('/api/notes').set(headers).send(original).expect(201)).body.note;
    expect(created).to.include(original);
    expect(new Date(created.createdAt).getTime()).to.be.closeTo(Date.now(), 10_000);
    const newApp = createApp({ store: createStore(pool), logger: pino({ level: 'silent' }) });
    const path = '/api/notes/' + created.id;
    await request(newApp).get(path).set('Cookie', owner.cookie).expect(200, { note: created });
    await other.agent.get('/api/notes').expect(200, { notes: [] });
    await other.agent.get(path).expect(404);
    await other.agent.put(path).set(headers).send(original).expect(404);
    await other.agent.delete(path).set(headers).expect(404);
    const updated = { title: 'Updated', content: '<ol><li><p>Next</p></li></ol>' };
    const saved = (await owner.agent.put(path).set(headers).send(updated).expect(200)).body.note;
    expect(saved).to.include(updated);
    await owner.agent.get('/api/notes').expect(200, { notes: [saved] });
    await owner.agent.delete(path).set(headers).expect(204);
    await owner.agent.get(path).expect(404);
    await owner.agent.post('/api/auth/logout').set(headers).expect(204);
    await request(newApp).get('/api/auth/me').set('Cookie', owner.cookie).expect(401);
    await owner.agent.post('/api/auth/login').set(headers).send(owner.credentials).expect(200, { user: owner.user });
  });

  it('rejects expired sessions', async () => {
    const { user } = await register();
    const token = 'a'.repeat(64);
    await store.createSession(hashToken(token), user.id, new Date(Date.now() - 10_000));
    await request(app).get('/api/auth/me').set('Cookie', 'notes_app_session=' + token).expect(401);
  });

  it('sends a one-time reset, replaces the password and revokes existing sessions', async () => {
    const owner = await register();
    const { email, password } = owner.credentials;
    const credentials = await store.findCredentials(email);
    const other = request.agent(app);
    await other.post('/api/auth/login').set(headers).send(owner.credentials).expect(200);
    let captureLink;
    const sent = new Promise((resolve) => { captureLink = resolve; });
    const resetApp = createApp({ store, logger: pino({ level: 'silent' }), sendPasswordReset: captureLinkEmail });

    function captureLinkEmail(recipient, token) {
      captureLink({ recipient, token });
    }

    const unknown = await request(resetApp).post('/api/auth/forgot-password').set(headers)
      .send({ email: randomUUID() + '@example.test' }).expect(202);
    await request(resetApp).post('/api/auth/forgot-password').set(headers).send({ email }).expect(202, unknown.body);
    const { recipient, token } = await sent;
    expect(recipient).to.equal(email);
    const [stored] = await pool.execute('SELECT token_hash FROM password_resets WHERE user_id = ?', [owner.user.id]);
    expect(stored[0].token_hash).to.equal(hashToken(token)).and.not.equal(token);
    const requestReset = (newPassword) => request(resetApp).post('/api/auth/reset-password').set(headers).send({ token, password: newPassword });
    const attempts = await Promise.all([requestReset('first new password'), requestReset('second new password')]);
    expect(attempts.map(({ status }) => status).sort()).to.deep.equal([204, 400]);
    const newPassword = attempts[0].status === 204 ? 'first new password' : 'second new password';
    await owner.agent.get('/api/auth/me').expect(401);
    await other.get('/api/auth/me').expect(401);
    await owner.agent.post('/api/auth/login').set(headers).send({ email, password }).expect(401);
    await owner.agent.post('/api/auth/login').set(headers).send({ email, password: newPassword }).expect(200);
    expect(await store.createSession(hashToken(randomUUID()), owner.user.id, new Date(Date.now() + 60_000), credentials.passwordHash)).to.equal(false);
    await requestReset('third new password').expect(400);
  });

  it('rejects expired reset tokens', async () => {
    const { user } = await register();
    const token = 'b'.repeat(64);
    expect(await store.savePasswordReset(user.id, hashToken(token), new Date(Date.now() - 30_000))).to.equal(true);
    expect(await store.savePasswordReset(user.id, hashToken('c'.repeat(64)), new Date(Date.now() + 60_000))).to.equal(false);
    await request(app).post('/api/auth/reset-password').set(headers)
      .send({ token, password: 'a new password' }).expect(400);
  });
});

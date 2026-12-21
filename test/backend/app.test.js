import { Writable } from 'node:stream';
import { expect } from 'chai';
import pino from 'pino';
import request from 'supertest';
import { createApp } from '../../server/app.js';

export const clientHeader = { 'X-Notes-Client': 'web' };
export const signup = { name: 'Ada', email: 'ada@example.test', password: 'correct horse' };

function memoryStore() {
  const users = new Map();
  const sessions = new Map();
  const notes = new Map();
  let nextId = 1;
  return {
    health: async () => {},
    async createUser(name, email, passwordHash) {
      if (users.has(email)) throw Object.assign(new Error('duplicate'), { code: 'ER_DUP_ENTRY' });
      const user = { id: users.size + 1, name, email };
      users.set(email, { ...user, passwordHash });
      return user;
    },
    findCredentials: async (email) => users.get(email),
    createSession: async (key, id) => sessions.set(key, id),
    findSession: async (key) => {
      const user = [...users.values()].find(({ id }) => id === sessions.get(key));
      if (!user) return null;
      return { id: user.id, name: user.name, email: user.email };
    },
    deleteSession: async (key) => sessions.delete(key),
    listNotes: async (userId) => [...notes.values()].filter((note) => note.userId === userId),
    getNote: async (userId, id) => notes.get(id)?.userId === userId ? notes.get(id) : null,
    async createNote(userId, fields) {
      const note = { ...fields, id: nextId++, userId };
      notes.set(note.id, note);
      return note;
    },
    async updateNote(userId, id, fields) {
      const note = await this.getNote(userId, id);
      return note ? Object.assign(note, fields) : null;
    },
    async deleteNote(userId, id) {
      return Boolean(await this.getNote(userId, id)) && notes.delete(id);
    },
  };
}

describe('Express controllers and middleware', () => {
  let app;
  let store;
  let logs;
  beforeEach(() => {
    logs = [];
    store = memoryStore();
    const logger = pino(new Writable({
      write(chunk, _encoding, done) {
        logs.push(JSON.parse(chunk.toString()));
        done();
      },
    }));
    app = createApp({ store, logger });
  });

  it('registers, protects the cookie, restores the session, logs out and logs in again', async () => {
    const agent = request.agent(app);
    await agent.get('/api/auth/me').expect(401);
    const registered = await agent.post('/api/auth/signup').set(clientHeader).send(signup).expect(201);
    expect(registered.body.user).to.deep.equal({ id: 1, name: 'Ada', email: signup.email });
    expect(registered.headers['set-cookie'][0]).to.include('HttpOnly').and.include('SameSite=Lax');
    await agent.get('/api/auth/me').expect(200, registered.body);
    await agent.post('/api/auth/logout').set(clientHeader).expect(204);
    await request(app).get('/api/auth/me').set('Cookie', registered.headers['set-cookie'][0].split(';')[0]).expect(401);
    await agent.post('/api/auth/login').set(clientHeader).send({ ...signup, password: 'wrong password' }).expect(401);
    await agent.post('/api/auth/login').set(clientHeader).send({ ...signup, email: 'ADA@example.test' }).expect(200, registered.body);
    await agent.post('/api/auth/signup').set(clientHeader).send(signup).expect(409);
    const events = logs.map(({ event }) => event).filter(Boolean);
    expect(events).to.deep.equal(['user.signup', 'user.logout', 'user.login']);
    expect(JSON.stringify(logs)).not.to.include(signup.password).and.not.to.include(signup.email);
  });

  it('supports full note CRUD and prevents all access by a second user', async () => {
    const owner = request.agent(app);
    const other = request.agent(app);
    await owner.post('/api/auth/signup').set(clientHeader).send(signup).expect(201);
    await other.post('/api/auth/signup').set(clientHeader).send({ ...signup, email: 'other@example.test' }).expect(201);
    const { body: { note } } = await owner.post('/api/notes').set(clientHeader)
      .send({ title: 'Agenda', content: '<p><strong>First</strong></p>' }).expect(201);
    const path = '/api/notes/' + note.id;
    await request(app).get('/api/notes').expect(401);
    await owner.get('/api/notes').expect(200, { notes: [note] });
    await other.get('/api/notes').expect(200, { notes: [] });
    await other.get(path).expect(404);
    await other.put(path).set(clientHeader).send({ title: 'Other', content: '' }).expect(404);
    await other.delete(path).set(clientHeader).expect(404);
    await owner.get(path).expect(200, { note });
    const edited = await owner.put(path).set(clientHeader).send({ title: 'Edited', content: '<h2>Next</h2>' }).expect(200);
    expect(edited.body.note).to.include({ title: 'Edited', content: '<h2>Next</h2>' });
    await owner.delete(path).set(clientHeader).expect(204);
    await owner.get(path).expect(404);
    expect(logs.filter(({ event }) => event?.startsWith('note.')).map(({ event }) => event))
      .to.deep.equal(['note.create', 'note.update', 'note.delete']);
  });

  it('returns structured validation and global error responses with request logs', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/signup').send(signup).expect(403);
    await agent.post('/api/auth/signup').set(clientHeader).send({ ...signup, email: 'invalid' }).expect(400);
    await agent.post('/api/auth/signup').set(clientHeader).type('json').send('{').expect(400, { error: 'The request contains invalid JSON.' });
    await agent.get('/api/missing').expect(404);
    store.health = async () => { throw new Error('internal database detail'); };
    const response = await agent.get('/api/health').expect(500, { error: 'Something went wrong. Please try again.' });
    expect(response.headers['x-request-id']).to.be.a('string');
    expect(logs.some((log) => log.msg === 'Request failed' && log.level === 50)).to.equal(true);
    expect(logs.some((log) => log.req?.method === 'GET' && log.res?.statusCode === 500)).to.equal(true);
    expect(JSON.stringify(logs)).not.to.include('internal database detail');
  });
});

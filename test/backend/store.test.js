import { expect } from 'chai';
import { createPool, createStore } from '../../server/store.js';

describe('MySQL data access', () => {
  it('requires a named MySQL database', () => {
    expect(() => createPool('postgres://localhost/test')).to.throw('DATABASE_URL');
    expect(() => createPool('mysql://localhost')).to.throw('DATABASE_URL');
  });

  it('passes values separately from SQL and scopes every note operation to the owner', async () => {
    const calls = [];
    const pool = { async execute(sql, params) {
      calls.push({ sql, params });
      return [sql.startsWith('SELECT') ? [] : { affectedRows: 0, insertId: 12 }];
    } };
    const store = createStore(pool);
    const note = { title: "Zain's note", content: '<p>Hello</p>' };
    await store.listNotes(7);
    await store.getNote(7, 12);
    await store.createNote(7, note);
    await store.updateNote(7, 12, note);
    expect(await store.deleteNote(7, 12)).to.equal(false);

    expect(calls.filter(({ sql }) => sql.startsWith('SELECT')).every(({ params }) => params[0] === 7)).to.equal(true);
    expect(calls.find(({ sql }) => sql.startsWith('INSERT')).params).to.deep.equal([7, note.title, note.content]);
    const update = calls.find(({ sql }) => sql.startsWith('UPDATE'));
    expect(update.sql).to.include('WHERE user_id = ? AND id = ?').and.not.include(note.title);
    expect(update.params).to.deep.equal([note.title, note.content, 7, 12]);
    expect(calls.at(-1).params).to.deep.equal([7, 12]);
  });
});

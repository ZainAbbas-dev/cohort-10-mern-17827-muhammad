import { expect } from 'chai';
import { createAuthService, hashPassword, hashToken, noteId, readNote, verifyPassword } from '../../server/services.js';

describe('Authentication and note services', () => {
  it('salts and verifies passwords without exposing plaintext', async () => {
    const first = await hashPassword('My test password');
    expect(first).not.to.equal(await hashPassword('My test password'));
    expect(first).not.to.include('My test password');
    expect(await verifyPassword('My test password', first)).to.equal(true);
    expect(await verifyPassword('wrong password', first)).to.equal(false);
  });

  it('stores only a hash of the session token with an expiry', async () => {
    let saved;
    const service = createAuthService({ createSession: (...args) => { saved = args; } });
    const session = await service.startSession(17);
    expect(session.token).to.match(/^[a-f0-9]{64}$/);
    expect(saved[0]).to.equal(hashToken(session.token)).and.not.equal(session.token);
    expect(saved[1]).to.equal(17);
    expect(saved[2].getTime()).to.be.greaterThan(Date.now());
  });

  it('trims titles and preserves supported formatting', () => {
    expect(readNote({ title: '  Agenda  ', content: '<h2>Today</h2><ul><li><p><strong>Review</strong></p></li></ul>' }))
      .to.deep.equal({ title: 'Agenda', content: '<h2>Today</h2><ul><li><p><strong>Review</strong></p></li></ul>' });
  });

  it('removes unsupported elements and attributes', () => {
    expect(readNote({ title: 'Agenda', content: '<p style="color:red"><span>Review</span><img src="/image.png"></p>' }).content).to.equal('<p>Review</p>');
  });

  it('rejects blank titles, oversized content and invalid IDs', () => {
    expect(() => readNote({ title: ' ', content: '' })).to.throw();
    expect(() => readNote({ title: 'Title', content: 'a'.repeat(100001) })).to.throw();
    for (const input of ['-1', '0', '1.5', '1e3', '4294967296']) expect(() => noteId(input)).to.throw('Invalid note ID');
    expect(noteId('4294967295')).to.equal(4294967295);
  });
});

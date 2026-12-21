import { expect } from 'chai';
import { createResetMailer } from '../../server/reset-mail.js';

describe('Password reset email', () => {
  it('posts the link to the configured email provider with the reset token in the fragment', async () => {
    let email;
    const send = createResetMailer({
      apiKey: 'test-key', from: 'Notes App <notes@example.test>', origin: 'https://notes.example.test', production: true,
      send: async (url, options) => {
        expect(url).to.equal('https://api.resend.com/emails');
        expect(options.headers.Authorization).to.equal('Bearer test-key');
        email = JSON.parse(options.body);
        return new Response(null, { status: 200 });
      },
    });
    await send('user@example.test', 'a'.repeat(64));
    expect(email.to).to.deep.equal(['user@example.test']);
    expect(email.text).to.include('https://notes.example.test/#reset=' + 'a'.repeat(64));
  });

  it('requires a configured sender and a trusted origin', () => {
    expect(createResetMailer({})).to.equal(undefined);
    expect(() => createResetMailer({ apiKey: 'test-key', from: 'notes@example.test', origin: 'http://notes.example.test', production: true }))
      .to.throw('APP_ORIGIN');
  });
});

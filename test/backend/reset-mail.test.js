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

  it('sends password resets through Brevo using the verified sender when configured', async () => {
    const token = 'b'.repeat(64);
    let request;
    const send = createResetMailer({
      apiKey: 'resend-key',
      from: 'Notes App <notes@example.test>',
      brevo: { apiKey: 'brevo-key', senderEmail: 'sender@example.test' },
      origin: 'https://notes.example.test',
      production: true,
      send: async (url, options) => {
        request = { url, ...options, message: JSON.parse(options.body) };
        return new Response(null, { status: 201 });
      },
    });

    await send('user@example.test', token);

    expect(request.url).to.equal('https://api.brevo.com/v3/smtp/email');
    expect(request.headers).to.include({ 'api-key': 'brevo-key', 'Content-Type': 'application/json' });
    expect(request.headers).to.not.have.property('Authorization');
    expect(request.message.sender).to.deep.equal({ name: 'Notes App', email: 'sender@example.test' });
    expect(request.message.to).to.deep.equal([{ email: 'user@example.test' }]);
    expect(request.message.subject).to.equal('Reset your Notes App password');
    expect(request.message.textContent).to.include('https://notes.example.test/#reset=' + token);
  });

  it('requires a configured sender and a trusted origin', () => {
    expect(createResetMailer({})).to.equal(undefined);
    expect(createResetMailer({ brevo: { apiKey: 'test-key' }, origin: 'https://notes.example.test' })).to.equal(undefined);
    expect(() => createResetMailer({ apiKey: 'test-key', from: 'notes@example.test', origin: 'http://notes.example.test', production: true }))
      .to.throw('APP_ORIGIN');
  });
});

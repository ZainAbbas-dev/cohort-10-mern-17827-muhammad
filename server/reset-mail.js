import { resetLifetimeMinutes } from './services.js';

export function createResetMailer({ apiKey, from, brevo, origin, production, send = fetch }) {
  const useBrevo = Boolean(brevo?.apiKey && brevo.senderEmail);
  if (!origin || (!useBrevo && (!apiKey || !from))) return undefined;
  const url = new URL(origin);
  const localHttp = !production && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!localHttp && url.protocol !== 'https:') || url.username || url.password || url.origin !== origin.replace(/\/$/, '')) {
    throw new Error('APP_ORIGIN must be the public HTTPS origin of Notes App.');
  }

  const endpoint = useBrevo ? 'https://api.brevo.com/v3/smtp/email' : 'https://api.resend.com/emails';
  const authorization = useBrevo ? { 'api-key': brevo.apiKey } : { Authorization: 'Bearer ' + apiKey };
  const subject = 'Reset your Notes App password';

  return async (email, token) => {
    const link = new URL('/', url);
    link.hash = new URLSearchParams({ reset: token }).toString();
    const text = [
      'Open this link to set a new password for Notes App:',
      link.href,
      `The link expires after ${resetLifetimeMinutes} minutes and can only be used once.`,
      'If you did not request this change, you can ignore this email.',
    ].join('\n\n');
    const message = useBrevo
      ? { sender: { name: 'Notes App', email: brevo.senderEmail }, to: [{ email }], subject, textContent: text }
      : { from, to: [email], subject, text };
    const response = await send(endpoint, {
      method: 'POST',
      headers: { ...authorization, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify(message),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('Reset email provider rejected the request.');
  };
}

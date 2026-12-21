import { resetLifetimeMinutes } from './services.js';

export function createResetMailer({ apiKey, from, origin, production, send = fetch }) {
  if (!apiKey || !from || !origin) return undefined;
  const url = new URL(origin);
  const localHttp = !production && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!localHttp && url.protocol !== 'https:') || url.username || url.password || url.origin !== origin.replace(/\/$/, '')) {
    throw new Error('APP_ORIGIN must be the public HTTPS origin of Notes App.');
  }

  return async (email, token) => {
    const link = new URL('/', url);
    link.hash = new URLSearchParams({ reset: token }).toString();
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        from,
        to: [email],
        subject: 'Reset your Notes App password',
        text: [
          'Open this link to set a new password for Notes App:',
          link.href,
          `The link expires after ${resetLifetimeMinutes} minutes and can only be used once.`,
          'If you did not request this change, you can ignore this email.',
        ].join('\n\n'),
      }),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('Reset email provider rejected the request.');
  };
}

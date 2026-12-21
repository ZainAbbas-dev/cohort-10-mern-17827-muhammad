import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';

const derive = promisify(scrypt);
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
export const resetLifetimeMinutes = 30;
const emailField = z.string().trim().max(254).pipe(z.email()).transform((email) => email.toLowerCase());
const passwordField = z.string().min(8, 'Use at least 8 characters for your password.').max(128);
const credentialsSchema = z.object({
  email: emailField,
  password: passwordField,
});
export const resetRequestSchema = z.object({ email: emailField });
const passwordResetSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/, 'This reset link is invalid.'), password: passwordField });
const signUpSchema = credentialsSchema.extend({ name: z.string().trim().min(1, 'Enter your name.').max(80) });
const profileSchema = signUpSchema.pick({ name: true, email: true }).extend({ currentPassword: z.string().max(128).optional() });
const noteSchema = z.object({
  title: z.string().trim().min(1, 'Enter a note title.').max(120),
  content: z.string().max(100000, 'This note is too long.'),
});

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derive(password, salt, 64)).toString('hex');
}

export async function verifyPassword(password, storedSecret) {
  const [salt, hash] = storedSecret.split(':');
  const expected = Buffer.from(hash, 'hex');
  const actual = await derive(password, salt, expected.length);
  return timingSafeEqual(actual, expected);
}

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function createAuthService(store) {
  const dummySecret = '0'.repeat(32) + ':' + '0'.repeat(128);
  return {
    async signUp(body) {
      const { name, email, password } = signUpSchema.parse(body);
      try {
        return await store.createUser(name, email, await hashPassword(password));
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'An account already uses that email.');
        throw error;
      }
    },
    async login(body) {
      const { email, password } = credentialsSchema.parse(body);
      const user = await store.findCredentials(email);
      const valid = await verifyPassword(password, user?.passwordHash ?? dummySecret);
      if (!user || !valid) throw new HttpError(401, 'Email or password is incorrect.');
      return { user: { id: user.id, name: user.name, email: user.email }, passwordHash: user.passwordHash };
    },
    async startSession(userId, passwordHash) {
      const token = randomBytes(32).toString('hex');
      const created = await store.createSession(hashToken(token), userId, new Date(Date.now() + sessionLifetime), passwordHash);
      if (created === false) throw new HttpError(401, 'Your password changed. Sign in with your new password.');
      return { token, maxAge: sessionLifetime };
    },
    async requestPasswordReset(email, sendPasswordReset) {
      const user = await store.findCredentials(email);
      if (!user) return;
      const token = randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + resetLifetimeMinutes * 60 * 1000);
      if (await store.savePasswordReset(user.id, user.email, hashToken(token), expiresAt)) {
        await sendPasswordReset(user.email, token);
      }
    },
    async resetPassword(body) {
      const { token, password } = passwordResetSchema.parse(body);
      const updated = await store.applyPasswordReset(hashToken(token), await hashPassword(password));
      if (!updated) throw new HttpError(400, 'This reset link is invalid, expired, or already used. Request a new one.');
    },
    async updateProfile(user, body) {
      const { name, email, currentPassword } = profileSchema.parse(body);
      let verifiedPasswordHash;
      if (email !== user.email) {
        if (!currentPassword) throw new HttpError(400, 'Enter your current password to change your email.');
        const credentials = await store.findCredentials(user.email);
        if (credentials?.id !== user.id || !await verifyPassword(currentPassword, credentials.passwordHash)) {
          throw new HttpError(400, 'Your current password is incorrect.');
        }
        verifiedPasswordHash = credentials.passwordHash;
      }
      try {
        const updated = await store.updateProfile(user, { name, email }, verifiedPasswordHash);
        if (!updated) throw new HttpError(409, 'Your account changed. Refresh the page and try again.');
        return updated;
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'An account already uses that email.');
        throw error;
      }
    },
    findSession: (token) => store.findSession(hashToken(token)),
    endSession: (token) => store.deleteSession(hashToken(token)),
  };
}

export function readNote(body) {
  const { title, content } = noteSchema.parse(body);
  return {
    title,
    content: sanitizeHtml(content, {
      allowedTags: ['p', 'br', 'strong', 'em', 's', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote'],
      allowedAttributes: {},
    }),
  };
}

export function noteId(value) {
  const id = Number(value);
  if (!/^\d+$/.test(value) || id < 1 || id > 4294967295) {
    throw new HttpError(400, 'Invalid note ID.');
  }
  return id;
}

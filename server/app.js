import express from 'express';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { ZodError } from 'zod';
import { createAuthService, HttpError, noteId, readNote, resetRequestSchema } from './services.js';

const cookieName = 'notes_app_session';
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

export function createApp({ store, logger = pino(), production = false, trustProxy = 0, assets, sendPasswordReset }) {
  const app = express();
  const auth = createAuthService(store);
  const cookie = { httpOnly: true, sameSite: 'lax', secure: production, path: '/' };

  app.set('trust proxy', trustProxy);
  app.use(pinoHttp({
    logger,
    genReqId(req, res) {
      const id = randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, path: req.url.split('?')[0] }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
    customLogLevel: (_req, res, error) => {
      if (error || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
  }));
  app.use(helmet({ strictTransportSecurity: production ? undefined : false }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!safeMethods.has(req.method) && req.get('X-Notes-Client') !== 'web') {
      return next(new HttpError(403, 'This request is missing the client header.'));
    }
    next();
  });
  app.use('/api', express.json({ limit: '256kb' }), cookieParser());
  app.get('/api/health', async (_req, res) => {
    await store.health();
    res.json({ status: 'ok' });
  });

  const authLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many attempts. Try again in a few minutes.' },
  });

  const resetLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 12,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many password reset attempts. Try again in a few minutes.' },
  });

  async function setSession(req, res, user, event, passwordHash) {
    const { token, maxAge } = await auth.startSession(user.id, passwordHash);
    res.cookie(cookieName, token, { ...cookie, maxAge });
    req.log.info({ event, userId: user.id }, 'Authentication succeeded');
  }

  async function requireUser(req, _res, next) {
    const token = req.cookies[cookieName];
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      throw new HttpError(401, 'Sign in to continue.');
    }
    const user = await auth.findSession(token);
    if (!user) throw new HttpError(401, 'Your session has expired. Sign in again.');
    req.user = user;
    next();
  }

  app.post('/api/auth/signup', authLimit, async (req, res) => {
    const user = await auth.signUp(req.body);
    await setSession(req, res, user, 'user.signup');
    res.status(201).json({ user });
  });
  app.post('/api/auth/login', authLimit, async (req, res) => {
    const { user, passwordHash } = await auth.login(req.body);
    await setSession(req, res, user, 'user.login', passwordHash);
    res.json({ user });
  });
  app.post('/api/auth/forgot-password', resetLimit, (req, res) => {
    const { email } = resetRequestSchema.parse(req.body);
    if (!sendPasswordReset) throw new HttpError(503, 'Password reset email is temporarily unavailable.');
    res.status(202).json({ message: 'If an account exists for that email, a reset link will be sent.' });
    void auth.requestPasswordReset(email, sendPasswordReset).catch((error) => {
      req.log.error({ event: 'user.password_reset_delivery_failed', errorType: error.name }, 'Could not send password reset email');
    });
  });
  app.post('/api/auth/reset-password', resetLimit, async (req, res) => {
    await auth.resetPassword(req.body);
    res.clearCookie(cookieName, cookie);
    req.log.info({ event: 'user.password_reset' }, 'Password reset completed');
    res.sendStatus(204);
  });
  app.get('/api/auth/me', requireUser, (req, res) => res.json({ user: req.user }));
  app.patch('/api/auth/me', authLimit, requireUser, async (req, res) => {
    const user = await auth.updateProfile(req.user, req.body);
    req.log.info({ event: 'user.profile_update', userId: user.id }, 'Profile updated');
    res.json({ user });
  });
  app.post('/api/auth/logout', requireUser, async (req, res) => {
    await auth.endSession(req.cookies[cookieName]);
    res.clearCookie(cookieName, cookie);
    req.log.info({ event: 'user.logout', userId: req.user.id }, 'User signed out');
    res.sendStatus(204);
  });

  const notes = express.Router();
  notes.use(requireUser);
  notes.get('/', async (req, res) => {
    res.json({ notes: await store.listNotes(req.user.id) });
  });
  notes.post('/', async (req, res) => {
    const note = await store.createNote(req.user.id, readNote(req.body));
    req.log.info({ event: 'note.create', userId: req.user.id, noteId: note.id }, 'Note created');
    res.status(201).json({ note });
  });
  notes.get('/:id', async (req, res) => {
    const note = await store.getNote(req.user.id, noteId(req.params.id));
    if (!note) throw new HttpError(404, 'Note not found.');
    res.json({ note });
  });
  notes.put('/:id', async (req, res) => {
    const note = await store.updateNote(req.user.id, noteId(req.params.id), readNote(req.body));
    if (!note) throw new HttpError(404, 'Note not found.');
    req.log.info({ event: 'note.update', userId: req.user.id, noteId: note.id }, 'Note updated');
    res.json({ note });
  });
  notes.delete('/:id', async (req, res) => {
    const id = noteId(req.params.id);
    if (!await store.deleteNote(req.user.id, id)) throw new HttpError(404, 'Note not found.');
    req.log.info({ event: 'note.delete', userId: req.user.id, noteId: id }, 'Note deleted');
    res.sendStatus(204);
  });
  app.use('/api/notes', notes);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'API endpoint not found.')));

  if (assets) {
    app.use(express.static(assets));
    app.get('/', (_req, res) => res.sendFile(join(assets, 'index.html')));
  }

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);

    let status = 500;
    let message = 'Something went wrong. Please try again.';
    if (err instanceof ZodError) {
      status = 400;
      message = err.issues[0]?.message ?? 'Check the submitted fields.';
    } else if (err instanceof HttpError) {
      status = err.status;
      message = err.message;
    } else if (err.type === 'entity.parse.failed') {
      status = 400;
      message = 'The request contains invalid JSON.';
    } else if (err.type === 'entity.too.large') {
      status = 413;
      message = 'The request is too large.';
    }
    const context = { status, errorType: err.name, code: err.code, userId: req.user?.id };
    if (status >= 500) req.log.error(context, 'Request failed');
    else req.log.warn(context, 'Request rejected');
    res.status(status).json({ error: message });
  });

  return app;
}

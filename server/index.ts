import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { Server } from 'socket.io';
import * as Sentry from '@sentry/node';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from './db.js';
import * as A from './auth.js';
import { routes } from './routes.js';
import { attachSocket } from './socket.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const SENTRY_DSN = process.env.SENTRY_DSN;

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || 0)
  });
}

async function bootstrap() {
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPass = process.env.ADMIN_PASSWORD;
  if (adminEmail && adminPass) {
    const exists = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (!exists) {
      await prisma.user.create({
        data: {
          email: adminEmail,
          password: await A.hashPassword(adminPass),
          role: 'ADMIN'
        }
      });
      console.log('[seed] admin created:', adminEmail);
    }
  }

  const app = Fastify({
    logger: true,
    trustProxy: true,
    bodyLimit: 1024 * 1024
  });

  app.setErrorHandler((err, req, reply) => {
    req.log.error(err);
    if (SENTRY_DSN && ((err as any).statusCode ?? 500) >= 500) {
      Sentry.captureException(err);
    }
    if (reply.sent) return;
    const status = (err as any).statusCode;
    const code = status && status >= 400 && status < 500 ? status : 500;
    reply.code(code).send({ error: code === 500 ? 'internal_error' : 'bad_request' });
  });

  const corsOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map(v => v.trim())
    .filter(Boolean);

  const io = new Server(app.server, {
    path: '/socket.io/',
    cors: {
      origin:
        corsOrigins.length > 0
          ? corsOrigins
          : process.env.NODE_ENV !== 'production',
      credentials: true
    },
    transports: ['polling', 'websocket']
  });

  app.addHook('onRequest', (req, reply, done) => {
    if (req.raw.url && req.raw.url.startsWith('/socket.io/')) {
      reply.hijack();
      return;
    }
    done();
  });

  attachSocket(io);

  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  await app.register(routes);

  app.get('/healthz', async (_req, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  const webRoot = path.join(__dirname, '../web');
  await app.register(fastifyStatic, { root: webRoot, prefix: '/' });

  app.setNotFoundHandler((req, reply) => {
    if (req.raw.url?.startsWith('/api')) return reply.code(404).send({ error: 'not_found' });
    reply.sendFile('index.html');
  });

  await app.listen({ port: PORT, host: '0.0.0.0' });
  console.log('▶ http://0.0.0.0:' + PORT);
}

process.on('unhandledRejection', reason => {
  console.error('[process] unhandled rejection', reason);
  if (SENTRY_DSN) Sentry.captureException(reason);
});

bootstrap().catch(async e => {
  console.error(e);
  if (SENTRY_DSN) {
    Sentry.captureException(e);
    await Sentry.flush(2000).catch(() => {});
  }
  process.exit(1);
});
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import * as Sentry from '@sentry/node';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from './db.js';
import * as A from './auth.js';
import * as E from './engine.js';
import { routes } from './routes.js';
import { attachSocket } from './socket.js';
import { getRuntimeStats } from './realtime.js';
import { duplicateRedis, getRedis, redisEnabled } from './redis.js';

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

  // Закрываем старые активные сессии без joinKey (формат до версии 2).
  const activeSessions = await prisma.gameSession.findMany({
    where: { status: { in: ['LOBBY', 'PLAYING'] } },
    select: { id: true, state: true }
  });
  const legacyIds = activeSessions
    .filter(s => E.isLegacyState(s.state))
    .map(s => s.id);
  if (legacyIds.length > 0) {
    await prisma.gameSession.updateMany({
      where: { id: { in: legacyIds } },
      data: { status: 'CLOSED', endedAt: new Date() }
    });
    console.log(`[sessions] closed legacy sessions: ${legacyIds.length}`);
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

  if (redisEnabled) {
    const pub = duplicateRedis();
    const sub = duplicateRedis();
    if (pub && sub) {
      io.adapter(createAdapter(pub, sub));
      console.log('[redis] Socket.IO adapter enabled');
    }
  }

  app.addHook('onRequest', (req, reply, done) => {
    if (req.raw.url && req.raw.url.startsWith('/socket.io/')) {
      reply.hijack();
      return;
    }
    done();
  });

  attachSocket(io);

  await app.register(cookie);
  const redisClient = getRedis();
  await app.register(rateLimit, {
    global: false,
    ...(redisClient ? { redis: redisClient } : {})
  });
  await app.register(routes);

  app.get('/healthz', async (_req, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  app.get('/metrics', async (req, reply) => {
    const token = process.env.METRICS_TOKEN;
    if (token && req.headers.authorization !== `Bearer ${token}`) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const stats = getRuntimeStats();
    const mem = process.memoryUsage();
    const lines = [
      '# HELP sat_uptime_seconds Process uptime in seconds',
      '# TYPE sat_uptime_seconds gauge',
      `sat_uptime_seconds ${Math.floor(process.uptime())}`,
      '# HELP sat_memory_rss_bytes Resident memory size in bytes',
      '# TYPE sat_memory_rss_bytes gauge',
      `sat_memory_rss_bytes ${mem.rss}`,
      '# HELP sat_heap_used_bytes V8 heap used in bytes',
      '# TYPE sat_heap_used_bytes gauge',
      `sat_heap_used_bytes ${mem.heapUsed}`,
      '# HELP sat_sessions_in_memory Sessions cached in memory',
      '# TYPE sat_sessions_in_memory gauge',
      `sat_sessions_in_memory ${stats.sessions}`,
      '# HELP sat_connected_sockets Active Socket.IO connections',
      '# TYPE sat_connected_sockets gauge',
      `sat_connected_sockets ${stats.connectedSockets}`,
      '# HELP sat_redis_enabled 1 if Redis adapter is enabled',
      '# TYPE sat_redis_enabled gauge',
      `sat_redis_enabled ${stats.redis ? 1 : 0}`,
      ''
    ];
    reply.type('text/plain; version=0.0.4; charset=utf-8').send(lines.join('\n'));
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
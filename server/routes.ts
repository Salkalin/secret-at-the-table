import { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { prisma } from './db.js';
import * as A from './auth.js';
import * as E from './engine.js';
import { setSession, getSession } from './socket.js';
import { SCENARIOS } from './scenarios.js';
import { accountRoutes } from './account.js';
import { paymentRoutes } from './payments/routes.js';
import { getScenarioPrice } from './payments/catalog.js';
import { getAllScenariosMerged, getScenarioMerged } from './scenarios-merge.js';
import { log } from './log.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FREE_SCENARIOS = new Set(['dinner']);
const HOST_FIELD_LIMITS: Record<string, number> = {
  firstName: 60,
  lastName: 60,
  description: 200,
  phone: 30,
  address: 200
};
const HOST_FIELD_LABELS: Record<string, string> = {
  firstName: 'Имя',
  lastName: 'Фамилия',
  description: 'Описание',
  phone: 'Телефон',
  address: 'Адрес'
};

function parseHostBody(body: any, mode: 'create' | 'patch') {
  const b = body || {};

  let email: string | undefined;
  if (mode === 'create' || b.email !== undefined) {
    email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    if (!email) return { error: 'missing_email' };
    if (!EMAIL_RE.test(email) || email.length > 254) return { error: 'bad_email' };
  }

  let password: string | undefined;
  const rawPass = b.password;
  if (mode === 'create') {
    if (typeof rawPass !== 'string' || rawPass.length === 0) {
      return { error: 'missing_password' };
    }
    if (rawPass.length < 8 || rawPass.length > 128) {
      return { error: 'weak_password' };
    }
    password = rawPass;
  } else if (rawPass !== undefined && rawPass !== '') {
    if (typeof rawPass !== 'string' || rawPass.length < 8 || rawPass.length > 128) {
      return { error: 'weak_password' };
    }
    password = rawPass;
  }

  const data: any = {};
  if (email !== undefined) data.email = email;
  if (password !== undefined) data.password = password;

  for (const [field, max] of Object.entries(HOST_FIELD_LIMITS)) {
    if (b[field] === undefined) continue;
    if (b[field] === null) {
      data[field] = null;
      continue;
    }
    if (typeof b[field] !== 'string') {
      return { error: 'bad_field', field };
    }
    const value = b[field].trim();
    if (value.length > max) {
      return {
        error: 'bad_field',
        field,
        label: HOST_FIELD_LABELS[field] || field,
        max
      };
    }
    data[field] = value || null;
  }

  if (b.expiresAt !== undefined) {
    if (b.expiresAt === null || b.expiresAt === '') {
      data.expiresAt = null;
    } else {
      const d = new Date(b.expiresAt);
      if (Number.isNaN(d.getTime())) return { error: 'bad_expires' };
      data.expiresAt = d;
    }
  }

  return { data };
}
const FULL_ACCESS_EMAILS = new Set(
  (process.env.FULL_ACCESS_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)
);

const newHostKey = () => randomBytes(24).toString('hex');
const newJoinKey = () => randomBytes(16).toString('hex');

async function activeUser(req: any) {
  const auth = await A.getActiveAuth(req);
  if (!auth) return null;
  const user = await prisma.user.findUnique({ where: { id: auth.uid } });
  if (!user || !user.active) return null;
  return user;
}

async function requireAdmin(req: any, reply: any) {
  const user = await activeUser(req);
  if (!user || user.role !== 'ADMIN') {
    reply.code(401).send({ error: 'unauthorized' });
    return null;
  }
  return user;
}

async function revokeUserSessions(userId: string) {
  await prisma.refreshSession
    .updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() }
    })
    .catch(() => {});
}

async function hasScenarioAccess(
  userId: string,
  role: string,
  email: string,
  scenarioId: string
) {
  if (role === 'ADMIN') return true;
  if (FREE_SCENARIOS.has(scenarioId)) return true;
  if (FULL_ACCESS_EMAILS.has(email.toLowerCase())) return true;
  // В разработке все сюжеты доступны, чтобы можно было тестировать контент.
  if (process.env.NODE_ENV !== 'production') return true;
  const purchase = await prisma.purchase.findUnique({
    where: { userId_scenarioId: { userId, scenarioId } }
  });
  return !!purchase;
}

function validateScenarioData(data: any): string | null {
  if (!data || typeof data !== 'object') return 'scenario must be an object';
  if (typeof data.title !== 'string' || !data.title.trim()) return 'title is required';
  if (!Array.isArray(data.chapters) || data.chapters.length === 0) {
    return 'at least one chapter is required';
  }
  if (!Array.isArray(data.suspects) || data.suspects.length < 2) {
    return 'at least two suspects are required';
  }
  if (!Array.isArray(data.clues)) return 'clues must be an array';

  const ids = new Set<string>();
  for (const s of data.suspects) {
    if (!s || typeof s.id !== 'string' || !s.id.trim()) return 'suspect id is required';
    if (ids.has(s.id)) return `duplicate suspect id: ${s.id}`;
    ids.add(s.id);
    if (typeof s.name !== 'string' || !s.name.trim()) return 'suspect name is required';
  }

  const guilty = data.suspects.filter((s: any) => s.isGuilty).length;
  if (guilty > 1) return 'only one suspect can be guilty';
  if (data.killerId && !ids.has(data.killerId)) return 'killerId must reference a suspect';
  if (guilty === 0 && !data.killerId) return 'killerId or isGuilty is required';

  for (const c of data.clues) {
    if (!c || typeof c.name !== 'string' || !c.name.trim()) return 'clue name is required';
    if (!Number.isInteger(c.round) || c.round < 1 || c.round > 4) {
      return 'clue round must be between 1 and 4';
    }
  }
  if (data.eliminationOrder) {
    if (!Array.isArray(data.eliminationOrder)) return 'eliminationOrder must be an array';
    for (const id of data.eliminationOrder) {
      if (typeof id !== 'string' || !ids.has(id)) {
        return 'eliminationOrder references an unknown suspect';
      }
    }
  }
  return null;
}

export async function routes(app: FastifyInstance) {
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    (req as any).rawBody = body;
    if (!body) return done(null, {});
    try { done(null, JSON.parse(body as string)); } catch (e: any) { e.statusCode = 400; done(e, undefined); }
  });

  await app.register(accountRoutes);
  await app.register(paymentRoutes);

  app.post('/api/partner-requests', {
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } }
  }, async (req, reply) => {
    const b = (req.body as any) || {};
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const phoneRaw = typeof b.phone === 'string' ? b.phone : '';
    const phone = phoneRaw.replace(/\D/g, '');
    const comment =
      typeof b.comment === 'string' ? b.comment.trim().slice(0, 1000) : '';
    if (name.length < 2 || name.length > 120) {
      return reply.code(400).send({ error: 'bad_name' });
    }
    if (phone.length < 10 || phone.length > 15) {
      return reply.code(400).send({ error: 'bad_phone' });
    }
    const lead = await prisma.partnerLead.create({
      data: { name, phone, comment: comment || null, source: 'landing' }
    });
    return { ok: true, id: lead.id };
  });

  // ============================================================
  // ADMIN: HOSTS
  // ============================================================

  app.get('/api/admin/hosts', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    return prisma.user.findMany({
      where: { role: 'HOST' },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, email: true, active: true, createdAt: true,
        firstName: true, lastName: true,
        expiresAt: true, description: true, phone: true, address: true
      }
    });
  });

  app.post('/api/admin/hosts', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const parsed = parseHostBody(req.body, 'create');
    if (parsed.error) return reply.code(400).send(parsed);
    const data = parsed.data;

    const exists = await prisma.user.findUnique({ where: { email: data.email } });
    if (exists) {
      return reply.code(409).send({
        error: 'exists',
        role: exists.role,
        active: exists.active
      });
    }

    const hash = await A.hashPassword(data.password);
    const u = await prisma.user.create({
      data: {
        email: data.email,
        password: hash,
        role: 'HOST',
        firstName: data.firstName ?? null,
        lastName: data.lastName ?? null,
        expiresAt: data.expiresAt ?? null,
        description: data.description ?? null,
        phone: data.phone ?? null,
        address: data.address ?? null
      }
    });
    return { id: u.id, email: u.email };
  });

  app.post('/api/admin/hosts/:id/toggle', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const { id } = req.params as any;
    const u = await prisma.user.findUnique({ where: { id } });
    if (!u) return reply.code(404).send({ error: 'not_found' });
    await prisma.user.update({
      where: { id },
      data: { active: !u.active, tokenVersion: { increment: 1 } }
    });
    await revokeUserSessions(id);
    return { ok: true, active: !u.active };
  });

  app.delete('/api/admin/hosts/:id', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const { id } = req.params as any;
    const auth = A.getAuthFromCookie(req);
    if (auth && auth.uid === id) {
      return reply.code(400).send({ error: 'cannot_delete_self' });
    }

    const sessionsCount = await prisma.gameSession.count({ where: { hostId: id } });
    if (sessionsCount > 0) {
      await prisma.user.update({ where: { id }, data: { active: false, tokenVersion: { increment: 1 } } });
      await revokeUserSessions(id);
      return { ok: true, softDeleted: true };
    }

    try {
      await prisma.user.delete({ where: { id } });
      return { ok: true };
    } catch {
      // FK Restrict (payments, purchases) — soft-delete
      await prisma.user.update({ where: { id }, data: { active: false, tokenVersion: { increment: 1 } } });
      await revokeUserSessions(id);
      return { ok: true, softDeleted: true };
    }
  });

  // ---- Admin: monitoring ----
  app.get('/api/admin/sessions', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;

    const sessions = await prisma.gameSession.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        host: { select: { email: true } },
        _count: { select: { logs: true } }
      }
    });

    // Один запрос логов на все сессии вместо N+1.
    const logRows = await prisma.gameLog.findMany({
      where: { sessionId: { in: sessions.map(s => s.id) } },
      select: { sessionId: true, event: true, payload: true, createdAt: true },
      orderBy: { createdAt: 'asc' }
    });
    const logsBySession = new Map<string, typeof logRows>();
    for (const row of logRows) {
      const list = logsBySession.get(row.sessionId) || [];
      list.push(row);
      logsBySession.set(row.sessionId, list);
    }

    // Считаем метрики для каждой сессии
    const result = await Promise.all(sessions.map(async s => {
      const state: any = s.state || {};
      const scenario =
        state.scenarioData ||
        SCENARIOS.find(x => x.id === s.scenario) ||
        SCENARIOS[0];
      const killerId =
        scenario?.killerId ??
        scenario?.suspects?.find((x: any) => x.isGuilty)?.id;

      const logs = logsBySession.get(s.id) || [];

      // Средняя длительность обсуждения
      const discLogs = logs.filter(
        l =>
          (l.event === 'phase:advance' || l.event === 'discussion:auto-advance') &&
          (l.event === 'discussion:auto-advance' ||
            ((l.payload as any)?.to === 'voting' &&
              (l.payload as any)?.from === 'discussion'))
      );
      const discDurations: number[] = [];
      for (const dl of discLogs) {
        const p = dl.payload as any;
        if (p.durationInPrevPhaseSec && p.durationInPrevPhaseSec > 0) {
          discDurations.push(p.durationInPrevPhaseSec);
        } else if (p.durationSec && p.durationSec > 0) {
          discDurations.push(p.durationSec);
        }
      }
      const avgDiscussionSec = discDurations.length
        ? Math.round(discDurations.reduce((a, b) => a + b, 0) / discDurations.length)
        : null;

      // Голоса: правильные/всего
      const votes = logs.filter(l => l.event === 'vote');
      const correctVotes = votes.filter(v => {
        const p = v.payload as any;
        return !!killerId && p?.suspectId === killerId;
      }).length;

      // Среднее время до голоса
      const voteTimes = votes
        .map(v => (v.payload as any)?.timeToVoteSec)
        .filter((n: number) => typeof n === 'number');
      const avgVoteDelaySec = voteTimes.length
        ? Math.round(voteTimes.reduce((a, b) => a + b, 0) / voteTimes.length)
        : null;

      // Игроки/команды из состояния сессии
      const stateTeams = Array.isArray(state.teams) ? state.teams : [];
      const playersCount =
        stateTeams.reduce(
          (n: number, t: any) => n + (Array.isArray(t.players) ? t.players.length : 0),
          0
        );
      const avgTeamSize = stateTeams.length
        ? Math.round((playersCount / stateTeams.length) * 10) / 10
        : null;

      return {
        id: s.id,
        code: s.code,
        scenario: s.scenario,
        status: s.status,
        createdAt: s.createdAt,
        endedAt: s.endedAt,
        hostEmail: s.host?.email ?? null,
        playersCount,
        logsCount: s._count.logs,
        metrics: {
          avgDiscussionSec,
          correctVotes,
          totalVotes: votes.length,
          correctVotesPercent: votes.length ? Math.round((correctVotes / votes.length) * 100) : null,
          avgVoteDelaySec,
          avgTeamSize
        }
      };
    }));

    return result;
  });

  app.get('/api/admin/sessions/:code/logs', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const { code } = req.params as any;

    const session = await prisma.gameSession.findUnique({ where: { code } });
    if (!session) return reply.code(404).send({ error: 'not_found' });

    const logs = await prisma.gameLog.findMany({
      where: { sessionId: session.id },
      orderBy: { createdAt: 'asc' }
    });

    return {
      session: {
        id: session.id,
        code: session.code,
        scenario: session.scenario,
        status: session.status,
        createdAt: session.createdAt,
        endedAt: session.endedAt
      },
      logs
    };
  });

  // ---- Host ----
  app.get('/api/host/sessions', async (req, reply) => {
    const user = await activeUser(req);
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    if (user.role === 'PLAYER') return reply.code(403).send({ error: 'forbidden' });
    return prisma.gameSession.findMany({
      where: { hostId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, code: true, scenario: true, status: true, createdAt: true, endedAt: true }
    });
  });

app.post('/api/host/sessions', async (req, reply) => {
  const user = await activeUser(req);
  if (!user) return reply.code(401).send({ error: 'unauthorized' });
  if (user.role === 'PLAYER') return reply.code(403).send({ error: 'forbidden' });

  const {
    scenarioId,
    isDemo,
    isCustom,
    totalRounds,
    roundDurationSec
  } = (req.body as any) || {};

  // ============================================================
  // КОНСТРУКТОР: своя игра
  // ============================================================
  if (isCustom) {
    let code = E.generateCode();
    while (await prisma.gameSession.findUnique({ where: { code } })) {
      code = E.generateCode();
    }

    const state = E.createInitialState(code, 'custom', false, {
      isCustom: true,
      totalRounds: Math.max(1, Math.min(5, Math.floor(Number(totalRounds) || 3))),
      roundDurationSec: Math.max(E.MIN_ROUND_DURATION_SEC, Math.min(1800, Math.floor(Number(roundDurationSec) || 600)))
    });
    state.hostKey = newHostKey();
    state.joinKey = newJoinKey();

    const session = await prisma.gameSession.create({
      data: {
        code,
        hostId: user.id,
        scenario: 'custom',
        state: state as any,
        status: 'LOBBY'
      }
    });
    setSession(code, state);

    await log({
      sessionId: session.id,
      code,
      event: 'session:create',
      actor: user.id,
      payload: {
        isCustom: true,
        totalRounds: state.totalRounds,
        roundDurationSec: state.roundDurationSec
      }
    });

    return { code, id: session.id, hostKey: state.hostKey, joinKey: state.joinKey };
  }

  // ============================================================
  // ОБЫЧНЫЙ СЦЕНАРИЙ
  // ============================================================
  const sc = await getScenarioMerged(scenarioId);
  if (!sc) return reply.code(400).send({ error: 'bad_scenario' });
  if (!(await hasScenarioAccess(user.id, user.role, user.email, sc.id))) {
    return reply.code(403).send({ error: 'scenario_locked' });
  }

  let code = E.generateCode();
  while (await prisma.gameSession.findUnique({ where: { code } })) {
    code = E.generateCode();
  }

  const state = E.createInitialState(code, sc.id, !!isDemo);
  state.hostKey = newHostKey();
  state.joinKey = newJoinKey();
  // Клонируем сценарий, чтобы host:inject-clue не мутировал общий SCENARIOS
  state.scenarioData = JSON.parse(JSON.stringify(sc));
  const session = await prisma.gameSession.create({
    data: {
      code,
      hostId: user.id,
      scenario: sc.id,
      state: state as any,
      status: 'LOBBY'
    }
  });
  setSession(code, state);

  await log({
    sessionId: session.id,
    code,
    event: 'session:create',
    actor: user.id,
    payload: {
      scenarioId: sc.id,
      scenarioTitle: sc.title,
      suspectsCount: sc.suspects.length,
      cluesCount: sc.clues.length,
      totalRounds: state.totalRounds,
      isDemo: !!isDemo
    }
  });

  return { code, id: session.id, hostKey: state.hostKey, joinKey: state.joinKey };
});

// ============================================
// Admin: editor for scenarios
// ============================================

// Получить смерженный сценарий + признак «есть ли правки»
app.get('/api/admin/scenarios/:id', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const { id } = req.params as any;
  const merged = await getScenarioMerged(id);
  if (!merged) return reply.code(404).send({ error: 'not_found' });
  const edit = await prisma.scenarioEdit.findUnique({ where: { id } });
  return { scenario: merged, hasEdit: !!edit, updatedAt: edit?.updatedAt ?? null };
});

// Сохранить правки (полная замена сценария)
app.post('/api/admin/scenarios/:id', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const { id } = req.params as any;
  const base = SCENARIOS.find(s => s.id === id);
  if (!base) return reply.code(404).send({ error: 'not_found' });
  const data = (req.body as any)?.data;
  if (!data || typeof data !== 'object') return reply.code(400).send({ error: 'bad_data' });
  const problem = validateScenarioData(data);
  if (problem) {
    return reply.code(400).send({ error: 'bad_scenario', details: problem });
  }

  await prisma.scenarioEdit.upsert({
    where: { id },
    update: { data },
    create: { id, data }
  });
  await prisma.scenarioEditHistory.create({
    data: { scenarioId: id, data }
  });
  // Храним последние 30 версий на сценарий.
  const old = await prisma.scenarioEditHistory.findMany({
    where: { scenarioId: id },
    orderBy: { createdAt: 'desc' },
    skip: 30,
    select: { id: true }
  });
  if (old.length > 0) {
    await prisma.scenarioEditHistory.deleteMany({
      where: { id: { in: old.map(o => o.id) } }
    });
  }

  return { ok: true };
});

app.get('/api/admin/scenarios/:id/history', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const { id } = req.params as any;
  const base = SCENARIOS.find(s => s.id === id);
  if (!base) return reply.code(404).send({ error: 'not_found' });
  return prisma.scenarioEditHistory.findMany({
    where: { scenarioId: id },
    orderBy: { createdAt: 'desc' },
    take: 30
  });
});

// Сбросить к базовой версии
app.delete('/api/admin/scenarios/:id', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const { id } = req.params as any;
  await prisma.scenarioEdit.deleteMany({ where: { id } });
  return { ok: true };
});

  app.patch('/api/admin/hosts/:id', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const { id } = req.params as any;
    const parsed = parseHostBody(req.body, 'patch');
    if (parsed.error) return reply.code(400).send(parsed);
    const data = parsed.data;

    const u = await prisma.user.findUnique({ where: { id } });
    if (!u) return reply.code(404).send({ error: 'not_found' });
    if (u.role !== 'HOST') return reply.code(400).send({ error: 'not_a_host' });

    // если меняется email — проверить уникальность
    if (data.email && data.email !== u.email) {
      const exists = await prisma.user.findUnique({ where: { email: data.email } });
      if (exists) {
        return reply.code(409).send({
          error: 'email_taken',
          role: exists.role,
          active: exists.active
        });
      }
    }

    const update: any = {};
    if (data.email) update.email = data.email;
    for (const field of Object.keys(HOST_FIELD_LIMITS)) {
      if (data[field] !== undefined) update[field] = data[field];
    }
    if (data.expiresAt !== undefined) update.expiresAt = data.expiresAt;
    if (data.password) {
      update.password = await A.hashPassword(data.password);
      update.tokenVersion = { increment: 1 };
    }

    await prisma.user.update({ where: { id }, data: update });
    if (data.password) await revokeUserSessions(id);
    return { ok: true };
  });

// Заявки партнёров с лендинга
app.get('/api/admin/partner-requests', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  return prisma.partnerLead.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100
  });
});

app.patch('/api/admin/partner-requests/:id', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const { id } = req.params as any;
  const b = (req.body as any) || {};
  const data: any = {};
  if (b.status !== undefined) {
    if (!['new', 'contacted', 'done'].includes(b.status)) {
      return reply.code(400).send({ error: 'bad_status' });
    }
    data.status = b.status;
  }
  if (b.note !== undefined) {
    data.note = typeof b.note === 'string' ? b.note.trim().slice(0, 1000) || null : null;
  }
  if (Object.keys(data).length === 0) return reply.code(400).send({ error: 'bad_data' });
  try {
    const lead = await prisma.partnerLead.update({ where: { id }, data });
    return lead;
  } catch {
    return reply.code(404).send({ error: 'not_found' });
  }
});

app.delete('/api/admin/partner-requests/:id', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const { id } = req.params as any;
  await prisma.partnerLead.deleteMany({ where: { id } });
  return { ok: true };
});

// Список всех сценариев (для левой колонки админки)
app.get('/api/admin/scenarios', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const edits = await prisma.scenarioEdit.findMany();  const editMap = new Map(edits.map(e => [e.id, e.updatedAt]));
  return SCENARIOS.map(s => ({
    id: s.id,
    title: s.title,
    description: s.description,
    icon: s.icon,
    hasEdit: editMap.has(s.id),
    updatedAt: editMap.get(s.id) ?? null
  }));
});

// ============================================
// Admin: flush scenarios edits into TS source
// ============================================

app.get('/api/admin/scenarios/:id/flush', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const { id } = req.params as any;

  const base = SCENARIOS.find(s => s.id === id);
  if (!base) return reply.code(404).send({ error: 'not_found' });

  const merged = await getScenarioMerged(id);
  if (!merged) return reply.code(404).send({ error: 'not_found' });

  // Генерируем TS-код объекта сценария (как в scenarios.ts)
  const ts = toTsObject(merged, 2);

  // Отдаём как файл
  reply.header('Content-Type', 'text/plain; charset=utf-8');
  reply.header(
    'Content-Disposition',
    `attachment; filename="${id}.ts.txt"`
  );
  return (
    `// Скопируй этот объект в server/scenarios.ts, заменив существующий с id="${id}"\n` +
    `// и запусти: git add server/scenarios.ts && git commit -m "chore(scenarios): sync ${id} from admin"\n\n` +
    ts
  );
});

/**
 * Сериализует объект в TS-код с отступами и правильным экранированием.
 * Сохраняет порядок ключей, как в объекте.
 */
function toTsString(value: string): string {
  // Многострочные строки (>200 символов или с \n) — через template literal,
  // чтобы не было гигантской однострочной простыни с \n
  const hasNewlines = value.includes('\n');
  const isLong = value.length > 200;

  if (hasNewlines || isLong) {
    // Экранируем только обратные кавычки и ${, чтобы не сломать template literal
    const escaped = value
      .replace(/\\/g, '\\\\')
      .replace(/`/g, '\\`')
      .replace(/\$\{/g, '\\${');
    return `\`${escaped}\``;
  }

  // Короткие строки — обычные одинарные кавычки
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
}

function toTsObject(value: any, indent: number): string {
  const pad = ' '.repeat(indent);
  const padInner = ' '.repeat(indent + 2);

  if (value === null) return 'null';
  if (typeof value === 'string') return toTsString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);

  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const items = value.map(v => padInner + toTsObject(v, indent + 2)).join(',\n');
    return `[\n${items}\n${pad}]`;
  }

  if (typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length === 0) return '{}';
    const lines = keys.map(k => {
      const key = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : `'${k}'`;
      return `${padInner}${key}: ${toTsObject(value[k], indent + 2)}`;
    });
    return `{\n${lines.join(',\n')}\n${pad}}`;
  }

  return 'undefined';
}

  app.get('/api/scenarios', async (req) => {
    const user = await activeUser(req);
    const owned = user
      ? new Set(
          (
            await prisma.purchase.findMany({
              where: { userId: user.id },
              select: { scenarioId: true }
            })
          ).map(p => p.scenarioId)
        )
      : new Set<string>();
    const hasFullAccess = !!user && (
      user.role === 'ADMIN' ||
      FULL_ACCESS_EMAILS.has(user.email.toLowerCase()) ||
      process.env.NODE_ENV !== 'production'
    );

    const list = await getAllScenariosMerged();
    return list.map(s => ({
      id: s.id,
      title: s.title,
      description: s.description,
      icon: s.icon,
      price: getScenarioPrice(s.id),
      rounds: E.TOTAL_ROUNDS,
      isLocked: !(
        hasFullAccess ||
        FREE_SCENARIOS.has(s.id) ||
        owned.has(s.id)
      )
    }));
  });

  app.get('/api/session/:code', async (req, reply) => {
    const { code } = req.params as any;
    const s = getSession(code);
    if (s) return E.publicState(s, { revealSolution: false });
    const dbS = await prisma.gameSession.findUnique({ where: { code } });
    if (!dbS) return reply.code(404).send({ error: 'not_found' });
    return E.publicState(E.migrateState(dbS.state as any), { revealSolution: false });
  });
}

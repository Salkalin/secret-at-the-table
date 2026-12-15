import { Server } from 'socket.io';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { prisma } from './db.js';
import * as E from './engine.js';
import { log } from './log.js';
import {
  acquireLock,
  deleteCachedSession,
  getCachedSession,
  redisEnabled,
  releaseLock,
  setCachedSession
} from './redis.js';

export const sessions = new Map<string, E.GameState>();
const clueTimers = new Map<string, NodeJS.Timeout>();
const votingTimers = new Map<string, NodeJS.Timeout>();
let connectedSockets = 0;

const VOTING_SECONDS = 60;
const SESSION_TTL_MS =
  Math.max(1, Number(process.env.SESSION_TTL_HOURS || 24)) * 60 * 60 * 1000;
const SESSION_TTL_SEC = Math.floor(SESSION_TTL_MS / 1000);
const LOG_RETENTION_DAYS = Math.max(
  0,
  Number(process.env.GAME_LOG_RETENTION_DAYS ?? 90)
);
const SESSION_RETENTION_DAYS = Math.max(
  0,
  Number(process.env.SESSION_RETENTION_DAYS ?? 30)
);

let sweeperStarted = false;
let lastMaintenance = 0;

const touch = (s: E.GameState) => {
  s.lastActivityAt = Date.now();
};

export const incConnectedSockets = () => {
  connectedSockets += 1;
};

export const decConnectedSockets = () => {
  connectedSockets = Math.max(0, connectedSockets - 1);
};

/** Не храним полный IP в игровых логах (только подсеть). */
export function maskIp(ip?: string): string | null {
  if (!ip) return null;
  if (ip.includes('.')) {
    const p = ip.split('.');
    return p.length === 4 ? `${p[0]}.${p[1]}.${p[2]}.0` : ip;
  }
  if (ip.includes(':')) {
    return ip.split(':').slice(0, 4).join(':') + ':*';
  }
  return ip;
}

export async function loadSession(code: string): Promise<E.GameState | null> {
  if (redisEnabled) {
    const cached = await getCachedSession(code);
    if (cached) {
      sessions.set(code, cached);
      return cached;
    }
  } else {
    const cached = sessions.get(code);
    if (cached) return cached;
  }

  const dbS = await prisma.gameSession.findUnique({ where: { code } });
  if (!dbS?.state || dbS.status === 'CLOSED') {
    sessions.delete(code);
    return null;
  }
  const s = E.migrateState(dbS.state as unknown as E.GameState);
  sessions.set(code, s);
  if (redisEnabled) await setCachedSession(code, s, SESSION_TTL_SEC);
  return s;
}

// ============================================================
// HOST ACCESS
// ============================================================

/** Сравнение ключа ведущего без утечки длины/префикса по времени. */
export function hasHostKey(s: E.GameState, key: unknown): boolean {
  if (!s.hostKey || typeof key !== 'string' || key.length === 0) return false;
  const a = Buffer.from(s.hostKey);
  const b = Buffer.from(key);
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** Сокет получает host-права только после screen:join/host:claim с ключом. */
export function hasHostAccess(socket: any, code: string): boolean {
  const set = socket.data?.hostCodes;
  return set instanceof Set && set.has(code);
}

export function grantHostAccess(socket: any, code: string) {
  if (!(socket.data.hostCodes instanceof Set)) socket.data.hostCodes = new Set();
  socket.data.hostCodes.add(code);
}

/** Роль конкретной команды (для reveal в кастомном режиме). */
export function playerRole(s: E.GameState, teamId: string | null | undefined) {
  const sc = E.scenarioOf(s);
  const killerId = sc.killerId ?? sc.suspects.find(x => x.isGuilty)?.id;
  const team = teamId ? s.teams.find(t => t.id === teamId) : null;
  return {
    suspectId: team?.suspectId ?? null,
    isKiller: !!(killerId && team?.suspectId && team.suspectId === killerId)
  };
}

export function newPlayerToken() {
  return randomBytes(18).toString('hex');
}

export function findPlayerByToken(s: E.GameState, token: string) {
  for (const team of s.teams) {
    for (const player of team.players || []) {
      if (player.token && player.token === token) return { team, player };
    }
  }
  return null;
}

export function ensurePlayerToken(
  team: E.TeamState,
  nickname: string,
  socketId: string
) {
  if (!team.players) team.players = [];
  let player = team.players.find(p => p.nickname === nickname);
  if (!player) {
    player = { socketId, nickname, joinedAt: Date.now() };
    team.players.push(player);
  }
  player.socketId = socketId;
  if (!player.token) player.token = newPlayerToken();
  return player;
}

// ============================================================
// TIMERS
// ============================================================

export function stopClueTimer(code: string) {
  const t = clueTimers.get(code);
  if (t) {
    clearInterval(t);
    clueTimers.delete(code);
  }
}

export function stopVotingTimer(code: string) {
  const t = votingTimers.get(code);
  if (t) {
    clearTimeout(t);
    votingTimers.delete(code);
  }
}

export async function emitRoles(io: Server, code: string, ns: E.GameState) {
  if (!ns.isCustom || ns.phase !== 'reveal') return;
  const sockets = await io.in(`play:${code}`).fetchSockets();
  for (const so of sockets) {
    const teamId = (so.data as any)?.teamId as string | undefined;
    so.emit('role', playerRole(ns, teamId));
  }
}

export function broadcastState(io: Server, code: string, ns: E.GameState) {
  const revealSolution = ns.phase === 'end';
  const screenPub = E.publicState(ns, { revealSolution, isScreen: true });
  const playPub = E.publicState(ns, { revealSolution: false });
  const hostPub = E.publicState(ns, { revealSolution, isHost: true });
  io.to(`screen:${code}`).emit('state', screenPub);
  io.to(`host:${code}`).emit('state', hostPub);
  io.to(`play:${code}`).emit('state', playPub);
  io.to(`watch:${code}`).emit('state', playPub);
  if (ns.isCustom && ns.phase === 'reveal') {
    void emitRoles(io, code, ns).catch(e => console.error('[roles] emit failed', e));
  }
}

export async function persistState(code: string, ns: E.GameState) {
  touch(ns);
  try {
    if (ns.phase === 'end') {
      await prisma.gameSession.update({
        where: { code },
        data: { status: 'FINISHED', endedAt: new Date(), state: ns as any }
      });
    } else {
      await prisma.gameSession.update({
        where: { code },
        data: { state: ns as any, status: ns.phase === 'lobby' ? 'LOBBY' : 'PLAYING' }
      });
    }
  } catch (e) {
    console.error('[persist] db update failed', e);
  }
  if (redisEnabled) await setCachedSession(code, ns, SESSION_TTL_SEC);
}

export async function dbSessionId(code: string): Promise<string | null> {
  const dbS = await prisma.gameSession.findUnique({
    where: { code },
    select: { id: true }
  });
  return dbS?.id ?? null;
}

async function autoAdvanceDiscussion(io: Server, code: string) {
  const s = await loadSession(code);
  if (!s || s.phase !== 'discussion') return;
  const ns = E.nextPhase(s);
  sessions.set(code, ns);
  stopClueTimer(code);
  stopVotingTimer(code);
  if (ns.phase === 'voting' && !ns.isDemo) startVotingTimer(io, code);

  const sessionId = await dbSessionId(code);
  if (sessionId) {
    await log({
      sessionId,
      code,
      event: 'discussion:auto-advance',
      actor: 'timer',
      payload: {
        round: s.round,
        durationSec: s.roundDurationSec,
        teamsVoted: s.teams.filter(t => t.vote).length
      }
    });
  }

  await persistState(code, ns);
  broadcastState(io, code, ns);
}

export function startClueTimer(io: Server, code: string) {
  stopClueTimer(code);
  const s0 = sessions.get(code);
  if (!s0 || s0.phase !== 'discussion') return;

  const timer = setInterval(async () => {
    const lock = await acquireLock(`clue:${code}`, 2500);
    if (!lock) return;
    try {
      const s = await loadSession(code);
      if (!s || s.phase !== 'discussion' || !s.roundStartedAt) {
        stopClueTimer(code);
        return;
      }
      if (s.roundPausedAt) return;
      const elapsed = Math.floor(
        (Date.now() - s.roundStartedAt - (s.roundPausedTotalMs || 0)) / 1000
      );
      const sc = E.scenarioOf(s);
      const roundClues = sc.clues
        .map((c, i) => ({ c, i }))
        .filter(x => x.c.round === s.round)
        .map(x => x.i);

      const times = s.isCustom
        ? E.clueTimesForRound(roundClues.length, s.roundDurationSec)
        : E.CLUE_TIMES_SEC;
      const shouldReveal = roundClues.filter((_, idx) => elapsed >= (times[idx] || 9999));
      let changed = false;
      let ns = s;
      for (const clueIdx of shouldReveal) {
        if (!ns.revealedClues.includes(clueIdx)) {
          ns = E.revealClue(ns, clueIdx);
          changed = true;
        }
      }
      if (changed) {
        const sessionId = await dbSessionId(code);
        if (sessionId) {
          await log({
            sessionId, code, event: 'clue:auto-reveal', actor: 'timer',
            payload: {
              round: ns.round,
              elapsedSec: elapsed,
              totalRevealed: ns.revealedClues.length,
              newRevealed: ns.revealedClues.filter((i: number) => !s.revealedClues.includes(i))
            }
          });
        }
        sessions.set(code, ns);
        await persistState(code, ns);
        broadcastState(io, code, ns);
      }

      // Обсуждение закончилось — переводим в голосование автоматически.
      if (elapsed >= s.roundDurationSec) {
        stopClueTimer(code);
        await autoAdvanceDiscussion(io, code);
      }
    } catch (e) {
      console.error('[timer] discussion tick failed', e);
    } finally {
      await releaseLock(`clue:${code}`, lock);
    }
  }, 1000);

  clueTimers.set(code, timer);
}

export function startVotingTimer(io: Server, code: string) {
  stopVotingTimer(code);
  const s0 = sessions.get(code);
  if (!s0 || s0.phase !== 'voting' || s0.isDemo) return;
  const elapsed = s0.votingStartedAt ? Date.now() - s0.votingStartedAt : 0;
  const delay = Math.max(0, VOTING_SECONDS * 1000 - elapsed);

  const t = setTimeout(async () => {
    const lock = await acquireLock(`voting:${code}`, 5000);
    if (!lock) return;
    try {
      const s = await loadSession(code);
      if (!s || s.phase !== 'voting' || s.isDemo) return;

      const ns = E.nextPhase(s);
      sessions.set(code, ns);
      stopClueTimer(code);
      if (ns.phase === 'discussion') startClueTimer(io, code);

      const sessionId = await dbSessionId(code);
      if (sessionId) {
        await log({
          sessionId,
          code,
          event: 'voting:auto-advance',
          actor: 'timer',
          payload: { round: s.round, teamsVoted: s.teams.filter(t => t.vote).length }
        });
      }

      await persistState(code, ns);
      broadcastState(io, code, ns);
    } catch (e) {
      console.error('[timer] voting tick failed', e);
    } finally {
      await releaseLock(`voting:${code}`, lock);
    }
  }, delay);

  votingTimers.set(code, t);
}

/** Восстанавливает таймеры после рестарта/переподключения. */
export function ensureSessionRuntime(io: Server, code: string) {
  const s = sessions.get(code);
  if (!s) return;
  touch(s);
  if (s.phase === 'discussion' && s.roundStartedAt) {
    startClueTimer(io, code);
  } else if (s.phase === 'voting' && s.votingStartedAt && !s.isDemo) {
    startVotingTimer(io, code);
  }
}

/** Убирает из памяти брошенные сессии и закрывает их в БД. */
export function startSessionSweeper() {
  if (sweeperStarted) return;
  sweeperStarted = true;
  const timer = setInterval(async () => {
    const now = Date.now();
    for (const [code, s] of sessions) {
      const last = s.lastActivityAt || 0;
      if (now - last < SESSION_TTL_MS) continue;
      stopClueTimer(code);
      stopVotingTimer(code);
      sessions.delete(code);
      if (redisEnabled) await deleteCachedSession(code);
      try {
        await prisma.gameSession.updateMany({
          where: { code, status: { in: ['LOBBY', 'PLAYING'] } },
          data: { status: 'CLOSED', endedAt: new Date() }
        });
      } catch (e) {
        console.error('[sessions] close failed', code, e);
      }
    }

    // Ежедневная ретенция: логи, закрытые сессии и истёкшие refresh-сессии.
    if (now - lastMaintenance > 24 * 60 * 60 * 1000) {
      lastMaintenance = now;
      try {
        if (LOG_RETENTION_DAYS > 0) {
          await prisma.gameLog.deleteMany({
            where: {
              createdAt: {
                lt: new Date(now - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000)
              }
            }
          });
        }
        if (SESSION_RETENTION_DAYS > 0) {
          await prisma.gameSession.deleteMany({
            where: {
              status: 'CLOSED',
              endedAt: {
                lt: new Date(now - SESSION_RETENTION_DAYS * 24 * 60 * 60 * 1000)
              }
            }
          });
        }
        await prisma.refreshSession.deleteMany({
          where: { expiresAt: { lt: new Date(now) } }
        });
      } catch (e) {
        console.error('[maintenance] retention cleanup failed', e);
      }
    }
  }, 5 * 60 * 1000);
  timer.unref?.();
}

// HELPERS
// ============================================================

export function getSession(code: string) {
  return sessions.get(code);
}

export function setSession(code: string, s: E.GameState) {
  sessions.set(code, s);
}

export function getRuntimeStats() {
  return {
    sessions: sessions.size,
    clueTimers: clueTimers.size,
    votingTimers: votingTimers.size,
    connectedSockets,
    redis: redisEnabled
  };
}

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

const sessions = new Map<string, E.GameState>();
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

/** Не храним полный IP в игровых логах (только подсеть). */
function maskIp(ip?: string): string | null {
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

async function loadSession(code: string): Promise<E.GameState | null> {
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
function hasHostKey(s: E.GameState, key: unknown): boolean {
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
function hasHostAccess(socket: any, code: string): boolean {
  const set = socket.data?.hostCodes;
  return set instanceof Set && set.has(code);
}

function grantHostAccess(socket: any, code: string) {
  if (!(socket.data.hostCodes instanceof Set)) socket.data.hostCodes = new Set();
  socket.data.hostCodes.add(code);
}

/** Роль конкретной команды (для reveal в кастомном режиме). */
function playerRole(s: E.GameState, teamId: string | null | undefined) {
  const sc = E.scenarioOf(s);
  const killerId = sc.killerId ?? sc.suspects.find(x => x.isGuilty)?.id;
  const team = teamId ? s.teams.find(t => t.id === teamId) : null;
  return {
    suspectId: team?.suspectId ?? null,
    isKiller: !!(killerId && team?.suspectId && team.suspectId === killerId)
  };
}

function newPlayerToken() {
  return randomBytes(18).toString('hex');
}

function findPlayerByToken(s: E.GameState, token: string) {
  for (const team of s.teams) {
    for (const player of team.players || []) {
      if (player.token && player.token === token) return { team, player };
    }
  }
  return null;
}

function ensurePlayerToken(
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

function stopClueTimer(code: string) {
  const t = clueTimers.get(code);
  if (t) {
    clearInterval(t);
    clueTimers.delete(code);
  }
}

function stopVotingTimer(code: string) {
  const t = votingTimers.get(code);
  if (t) {
    clearTimeout(t);
    votingTimers.delete(code);
  }
}

async function emitRoles(io: Server, code: string, ns: E.GameState) {
  if (!ns.isCustom || ns.phase !== 'reveal') return;
  const sockets = await io.in(`play:${code}`).fetchSockets();
  for (const so of sockets) {
    const teamId = (so.data as any)?.teamId as string | undefined;
    so.emit('role', playerRole(ns, teamId));
  }
}

function broadcastState(io: Server, code: string, ns: E.GameState) {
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

async function persistState(code: string, ns: E.GameState) {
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

async function dbSessionId(code: string): Promise<string | null> {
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

function startClueTimer(io: Server, code: string) {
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

function startVotingTimer(io: Server, code: string) {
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
function ensureSessionRuntime(io: Server, code: string) {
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
function startSessionSweeper() {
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

// ============================================================
// SOCKET
// ============================================================

export function attachSocket(io: Server) {
  startSessionSweeper();
  io.on('connection', socket => {
    connectedSockets += 1;
    console.log('[socket] connected', socket.id);

    // Ограничиваем поток служебных событий от одного сокета.
    socket.use((packet, next) => {
      const now = Date.now();
      const w = (socket.data.rlWindow as any) || { start: now, count: 0 };
      if (now - w.start > 10_000) {
        w.start = now;
        w.count = 0;
      }
      w.count += 1;
      socket.data.rlWindow = w;
      if (w.count > 150) {
        socket.emit('server:error', { error: 'rate_limit' });
        return;
      }
      next();
    });

    // ============================================================
    // SCREEN
    // ============================================================

    socket.on('screen:join', async (
      { code, hostKey }: { code: string; hostKey?: string },
      cb?: any
    ) => {
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      ensureSessionRuntime(io, code);

      const isHost = hasHostKey(s, hostKey);
      if (isHost) {
        grantHostAccess(socket, code);
        socket.join(`host:${code}`);
        socket.leave(`screen:${code}`);
      } else {
        socket.join(`screen:${code}`);
      }

      let claimed = false;
      if (isHost && s.isCustom && !s.hostClaimed) {
        s.hostClaimed = true;
        claimed = true;
        await persistState(code, s);
        broadcastState(io, code, s);
      }

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'screen:join',
          actor: socket.id,
          payload: {
            socketId: socket.id,
            isHost,
            hostClaimedNow: claimed,
            userAgent: (socket.handshake.headers['user-agent'] || '').slice(0, 120),
            ip: maskIp(socket.handshake.address)
          }
        });
      }

      cb?.({
        isHost,
        state: E.publicState(s, {
          revealSolution: s.phase === 'end',
          isHost,
          isScreen: true
        })
      });
    });

    socket.on('host:claim', async (
      { code, hostKey }: { code: string; hostKey?: string },
      cb?: any
    ) => {
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      if (!hasHostKey(s, hostKey)) return cb?.({ error: 'forbidden' });
      if (!s.isCustom) return cb?.({ error: 'not_custom' });

      if (s.hostClaimed) {
        return cb?.({ error: 'already_claimed' });
      }

      grantHostAccess(socket, code);
      socket.join(`host:${code}`);
      socket.leave(`screen:${code}`);
      s.hostClaimed = true;
      await persistState(code, s);
      broadcastState(io, code, s);

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'host:claim', actor: socket.id,
          payload: { socketId: socket.id }
        });
      }

      cb?.({
        ok: true,
        state: E.publicState(s, { revealSolution: false, isHost: true })
      });
    });

    socket.on('session:watch', async ({ code }: { code: string }, cb?: any) => {
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      socket.join(`watch:${code}`);
      ensureSessionRuntime(io, code);

      cb?.({ state: E.publicState(s, { revealSolution: false }) });
    });

    socket.on('session:unwatch', ({ code }: { code: string }) => {
      socket.leave(`watch:${code}`);
    });

    socket.on('player:join', async (payload: {
      code: string;
      nickname: string;
      wantCaptain: boolean;
      reconnectTeamId?: string;
      targetTeamId?: string;
      joinKey?: string;
      playerToken?: string;
    }, cb?: any) => {
      const { code, wantCaptain, reconnectTeamId } = payload;
      const nickname = String(payload.nickname || '').trim().slice(0, 32);
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      ensureSessionRuntime(io, code);
      if (!nickname) return cb?.({ error: 'no_name' });

      const playerToken =
        typeof payload.playerToken === 'string' ? payload.playerToken : undefined;

      // Восстановление по подписанному токену: ник и команда берутся
      // из состояния, а не из тела запроса — перехватить капитанство нельзя.
      const byToken = playerToken ? findPlayerByToken(s, playerToken) : null;
      if (byToken) {
        const { team, player } = byToken;
        team.captainId = team.captainName === player.nickname ? socket.id : team.captainId;
        const isCap = team.captainName === player.nickname;
        player.socketId = socket.id;
        socket.data = {
          ...(socket.data as any),
          code,
          teamId: team.id,
          isCaptain: isCap,
          nickname: player.nickname
        };
        socket.join(`play:${code}`);

        const dbS = await prisma.gameSession.findUnique({ where: { code } });
        if (dbS) {
          await log({
            sessionId: dbS.id, code, event: 'player:reconnect', actor: player.nickname,
            payload: { teamId: team.id, isCaptain: isCap, socketId: socket.id }
          });
        }
        await persistState(code, s);
        broadcastState(io, code, s);
        const role = playerRole(s, team.id);
        if (s.phase === 'reveal') socket.emit('role', role);
        return cb?.({
          state: E.publicState(s, { revealSolution: false }),
          teamId: team.id,
          isCaptain: isCap,
          playerToken,
          ...role
        });
      }

      // Первый вход/переподключение без токена требуют ключ из QR.
      if (s.joinKey && payload.joinKey !== s.joinKey) {
        return cb?.({ error: 'bad_join_key' });
      }

      let teamId: string | null = null;
      let isCaptain = false;

      if (reconnectTeamId && !s.joinKey) {
        const existing = s.teams.find(t => t.id === reconnectTeamId);
        if (existing) {
          const legacyPlayer = (existing.players || []).find(
            p => p.nickname.trim().toLowerCase() === nickname.trim().toLowerCase()
          );
          if (legacyPlayer?.token) {
            return cb?.({ error: 'token_required' });
          }
          teamId = existing.id;
          const player = ensurePlayerToken(existing, nickname, socket.id);
          isCaptain = existing.captainName === player.nickname;
          if (isCaptain) existing.captainId = socket.id;
          socket.data = { ...(socket.data as any), code, teamId, isCaptain, nickname: player.nickname };
          socket.join(`play:${code}`);

          const dbS = await prisma.gameSession.findUnique({ where: { code } });
          if (dbS) {
            await log({
              sessionId: dbS.id, code, event: 'player:reconnect',
              actor: player.nickname,
              payload: {
                teamId, isCaptain, socketId: socket.id,
                userAgent: (socket.handshake.headers['user-agent'] || '').slice(0, 120)
              }
            });
          }

          await persistState(code, s);
          broadcastState(io, code, s);
          const role = playerRole(s, teamId);
          if (s.phase === 'reveal') socket.emit('role', role);
          return cb?.({
            state: E.publicState(s, { revealSolution: false }),
            teamId,
            isCaptain,
            playerToken: player.token,
            ...role
          });
        }
      }

      const nicknameKey = nickname.trim().toLowerCase();
      const nicknameTaken = s.teams.some(t =>
        (t.players || []).some(p => p.nickname.trim().toLowerCase() === nicknameKey)
      );

      if (s.isCustom) {
        // В новых сессиях (с joinKey) занятую команду/карточку можно
        // продолжить только по playerToken. Без токена создаём новую команду.
        const candidates = s.joinKey
          ? []
          : s.teams.filter(
              t => t.captainName?.trim().toLowerCase() === nicknameKey
            );
        const mine =
          candidates.find(t => t.suspectId) ||
          candidates.find(t => (s.eliminatedTeamIds || []).includes(t.id)) ||
          candidates[0];
        if (mine) {
          if ((mine.players || []).some(p => p.token)) {
            return cb?.({ error: 'token_required' });
          }
          mine.captainId = socket.id;
          ensurePlayerToken(mine, nickname.trim(), socket.id);
          teamId = mine.id;
          isCaptain = false;
        } else if (s.phase === 'lobby' || s.phase === 'build') {
          if (nicknameTaken) return cb?.({ error: 'name_taken' });
          const id = Math.random().toString(36).slice(2, 10);
          s.teams.push({
            id,
            name: nickname.trim(),
            score: 0,
            captainId: socket.id,
            captainName: nickname.trim(),
            vote: null,
            joinedAt: Date.now(),
            roundScores: [],
            players: [
              { socketId: socket.id, nickname: nickname.trim(), joinedAt: Date.now() }
            ]
          });
          teamId = id;
          isCaptain = false;
        } else {
          return cb?.({ error: 'game_started' });
        }
      } else if (wantCaptain) {
        if (s.teams.length >= 8) return cb?.({ error: 'too_many_teams' });
        if (nicknameTaken) return cb?.({ error: 'name_taken' });
        // Защита от дубликата названия стола
        const wantedName = nickname.trim();
        const normalized = wantedName.toLowerCase();
        const duplicate = s.teams.find(
          t =>
            t.name.trim().toLowerCase() === normalized ||
            t.name.trim().toLowerCase().replace(/\s*\(стол\)$/i, '') === normalized
        );
        if (duplicate) {
          return cb?.({ error: 'duplicate_name' });
        }

        const id = Math.random().toString(36).slice(2, 10);
        s.teams.push({
          id,
          name: wantedName,
          score: 0,
          captainId: socket.id,
          captainName: wantedName,
          vote: null,
          joinedAt: Date.now(),
          roundScores: [],
          players: [
            { socketId: socket.id, nickname: wantedName, joinedAt: Date.now() }
          ]
        });
        teamId = id;
        isCaptain = true;
      } else {
        const targetTeamId = (payload as any).targetTeamId as string | undefined;

        // Нельзя переключаться после старта игры
        if (s.phase !== 'lobby' && s.phase !== 'build') {
          return cb?.({ error: 'game_started' });
        }

        if (nicknameTaken) {
          if (s.joinKey) return cb?.({ error: 'name_taken' });
          const hasToken = s.teams.some(t =>
            (t.players || []).some(
              p =>
                p.nickname.trim().toLowerCase() === nicknameKey && !!p.token
            )
          );
          if (hasToken) return cb?.({ error: 'token_required' });
        }

        let t = targetTeamId
          ? s.teams.find(x => x.id === targetTeamId)
          : s.teams.find(x => x.captainId) || s.teams[0];

        if (!t) return cb?.({ error: 'no_teams' });

        if (!t.players) t.players = [];
        const existing = t.players.find(
          p => p.nickname.trim().toLowerCase() === nickname.trim().toLowerCase()
        );
        if (existing) {
          existing.socketId = socket.id;
        } else {
          for (const other of s.teams) {
            if (other.id !== t.id && other.players) {
              other.players = other.players.filter(
                p =>
                  p.nickname.trim().toLowerCase() !==
                  nickname.trim().toLowerCase()
              );
            }
          }
          t.players.push({
            socketId: socket.id,
            nickname: nickname.trim(),
            joinedAt: Date.now()
          });
        }

        teamId = t.id;
        isCaptain = false;
      }

      socket.data = { ...(socket.data as any), code, teamId, isCaptain, nickname };
      socket.join(`play:${code}`);

      const joinedTeam = teamId ? s.teams.find(t => t.id === teamId) : null;
      const joinedPlayer = joinedTeam
        ? ensurePlayerToken(joinedTeam, nickname.trim(), socket.id)
        : null;

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'player:join',
          actor: nickname,
          payload: {
            teamId, isCaptain, socketId: socket.id,
            userAgent: (socket.handshake.headers['user-agent'] || '').slice(0, 120)
          }
        });
      }

      const pub = E.publicState(s, { revealSolution: false });
      await persistState(code, s);
      broadcastState(io, code, s);
      const role = playerRole(s, teamId);
      if (s.phase === 'reveal') socket.emit('role', role);
      cb?.({
        state: pub,
        teamId,
        isCaptain,
        playerToken: joinedPlayer?.token,
        ...role
      });
    });

    // ============================================================
    // HOST: ADVANCE / PREV / RESET / PAUSE / CLOSE
    // ============================================================

    socket.on('host:advance', async ({ code }: { code: string }, cb?: any) => {
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });
      if (
        s.phase === 'build' &&
        (!s.customSetup || (s.customCards?.length ?? 0) < 2)
      ) {
        return cb?.({ error: 'not_ready' });
      }

      // Для custom: из lobby переходим в build, а не в intro
      const fromPhase = s.phase;
      const ns = E.nextPhase(s);
      sessions.set(code, ns);
      stopClueTimer(code);
      stopVotingTimer(code);

      if (ns.phase === 'discussion') startClueTimer(io, code);
      if (ns.phase === 'voting' && !ns.isDemo) startVotingTimer(io, code);

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'phase:advance', actor: 'host',
          payload: {
            from: fromPhase,
            to: ns.phase,
            round: ns.round || s.round,
            totalRounds: ns.totalRounds,
            isCustom: ns.isCustom,
            roundLabel: ns.round === 0 ? 'подготовка' : `раунд ${ns.round}`,
            durationInPrevPhaseSec: ns.roundStartedAt && s.roundStartedAt
              ? Math.round((Date.now() - s.roundStartedAt) / 1000)
              : null
          }
        });
      }

      await persistState(code, ns);
      broadcastState(io, code, ns);
      cb?.({
        state: E.publicState(ns, { revealSolution: ns.phase === 'end', isHost: true })
      });
    });

    socket.on('host:prev', async ({ code }: { code: string }, cb?: any) => {
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });
      const ns = E.prevPhase(s);
      if (ns === s) return cb?.({ error: 'no_prev' });
      sessions.set(code, ns);
      stopClueTimer(code);
      stopVotingTimer(code);
      if (ns.phase === 'discussion') startClueTimer(io, code);

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'phase:prev', actor: 'host',
          payload: { from: s.phase, to: ns.phase, round: ns.round, isCustom: ns.isCustom }
        });
      }

      await persistState(code, ns);
      broadcastState(io, code, ns);
      cb?.({
        state: E.publicState(ns, { revealSolution: ns.phase === 'end', isHost: true })
      });
    });

    socket.on('host:reset', async ({ code }: { code: string }, cb?: any) => {
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });
      const ns = E.resetSession(s);
      sessions.set(code, ns);
      stopClueTimer(code);
      stopVotingTimer(code);

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'session:reset', actor: 'host',
          payload: {
            prevPhase: s.phase,
            prevRound: s.round,
            teamsCount: s.teams.length,
            isCustom: ns.isCustom
          }
        });
      }

      await persistState(code, ns);
      broadcastState(io, code, ns);
      cb?.({ state: E.publicState(ns, { revealSolution: false, isHost: true }) });
    });

    socket.on('host:toggle-pause', async ({ code }: { code: string }, cb?: any) => {
      const s = await loadSession(code);
      if (!s || s.phase !== 'discussion') return cb?.({ error: 'not_discussion' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });
      const ns: any = { ...s };
      if (ns.roundPausedAt) {
        const pauseDur = Math.round((Date.now() - ns.roundPausedAt) / 1000);
        ns.roundPausedTotalMs = (ns.roundPausedTotalMs || 0) + (Date.now() - ns.roundPausedAt);
        ns.roundPausedAt = null;

        const dbS = await prisma.gameSession.findUnique({ where: { code } });
        if (dbS) {
          await log({
            sessionId: dbS.id, code, event: 'timer:toggle-pause', actor: 'host',
            payload: { paused: false, pausedDurationSec: pauseDur, round: ns.round }
          });
        }
      } else {
        ns.roundPausedAt = Date.now();
        const dbS = await prisma.gameSession.findUnique({ where: { code } });
        if (dbS) {
          await log({
            sessionId: dbS.id, code, event: 'timer:toggle-pause', actor: 'host',
            payload: {
              paused: true, round: ns.round,
              elapsedSec: s.roundStartedAt
                ? Math.round((Date.now() - s.roundStartedAt) / 1000)
                : 0
            }
          });
        }
      }
      sessions.set(code, ns);
      await persistState(code, ns);
      broadcastState(io, code, ns);
      cb?.({ ok: true, paused: !!ns.roundPausedAt });
    });

        socket.on('host:inject-clue', async (
      { code, clue }: {
        code: string;
        clue: { name: string; desc: string; icon?: string; type?: string };
      },
      cb?: any
    ) => {
      const s = await loadSession(code);
      if (!s || !s.isCustom) return cb?.({ error: 'not_custom' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });
      if (s.phase !== 'discussion' && s.phase !== 'story' && s.phase !== 'reveal') {
        return cb?.({ error: 'not_discussion' });
      }
      if (!clue || !clue.desc || !clue.desc.trim()) return cb?.({ error: 'empty' });

      const sc = E.scenarioOf(s);
      if (!sc.clues) sc.clues = [];

      const newClue = {
        round: s.round,
        icon: clue.icon || 'fa-bullhorn',
        type: clue.type || 'вброс',
        name: String(clue.name || 'Новая улика').slice(0, 60),
        desc: String(clue.desc).slice(0, 300)
      };

      sc.clues.push(newClue);
      s.revealedClues.push(sc.clues.length - 1);

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'host:inject-clue', actor: 'host',
          payload: { round: s.round, clue: newClue }
        });
      }

      await persistState(code, s);
      broadcastState(io, code, s);
      cb?.({ ok: true });
    });

    socket.on('host:close', async ({ code }: { code: string }, cb?: any) => {
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });
      stopClueTimer(code);
      stopVotingTimer(code);
      sessions.delete(code);
      if (redisEnabled) await deleteCachedSession(code);

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'session:close', actor: 'host',
          payload: {
            finalPhase: s.phase,
            finalRound: s.round,
            teamsCount: s.teams.length,
            isCustom: s.isCustom,
            teams: s.teams.map(t => ({
              name: t.name, score: t.score, roundScores: t.roundScores
            })),
            endedAt: new Date().toISOString()
          }
        });
        await prisma.gameSession.update({
          where: { code },
          data: { status: 'CLOSED', endedAt: new Date(), state: s as any }
        });
      }

      io.to(`play:${code}`).emit('session:kill');
      io.in(`play:${code}`).disconnectSockets(true);
      cb?.({ ok: true });
    });

    // ============================================================
    // TEAM: VOTE / CAPTAIN / LEAVE
    // ============================================================

    socket.on('team:vote', async (
      { code, suspectId }: { code: string; suspectId: string },
      cb?: any
    ) => {
      const s = await loadSession(code);
      if (!s || s.phase !== 'voting') return cb?.({ error: 'not_voting' });
      const { teamId, nickname } = (socket.data as any) || {};
      if (!teamId) return cb?.({ error: 'no_team' });
      const team = s.teams.find(t => t.id === teamId);
      if (!team) return cb?.({ error: 'no_team' });
      if ((s.eliminatedTeamIds || []).includes(teamId)) return cb?.({ error: 'eliminated' });
      if (!s.isCustom && !(socket.data as any).isCaptain) return cb?.({ error: 'not_captain' });
      if (
        typeof suspectId !== 'string' ||
        !E.scenarioOf(s).suspects.some(x => x.id === suspectId)
      ) {
        return cb?.({ error: 'bad_suspect' });
      }
      team.vote = suspectId;

      const roundStartMs = s.roundStartedAt || 0;
      const timeToVoteSec = roundStartMs ? Math.round((Date.now() - roundStartMs) / 1000) : null;

      const sessionId = await dbSessionId(code);
      if (sessionId) {
        await log({
          sessionId, code, event: 'vote', actor: nickname ?? teamId,
          payload: {
            teamId, teamName: team.name, suspectId, round: s.round,
            timeToVoteSec,
            teamsVotedSoFar: s.teams.filter(t => t.vote).length,
            teamsTotal: s.teams.length
          }
        });
      }

      await persistState(code, s);
      broadcastState(io, code, s);
      cb?.({ ok: true });
    });

    socket.on('team:set-captain', async (
      { code, newCaptainSocketId }: { code: string; newCaptainSocketId: string },
      cb?: any
    ) => {
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      if (s.phase !== 'lobby' && s.phase !== 'build') return cb?.({ error: 'game_started' });

      const { teamId, isCaptain, nickname } = (socket.data as any) || {};
      if (!isCaptain) return cb?.({ error: 'not_captain' });

      const team = s.teams.find(t => t.id === teamId);
      if (!team) return cb?.({ error: 'no_team' });
      if (!team.players) team.players = [];

      const target = team.players.find(p => p.socketId === newCaptainSocketId);
      if (!target) return cb?.({ error: 'player_not_found' });

      team.captainId = target.socketId;
      team.captainName = target.nickname;

      const socketsInRoom = await io.in(`play:${code}`).fetchSockets();
      for (const sock of socketsInRoom) {
        const d = sock.data as any;
        if (d?.teamId === team.id) {
          d.isCaptain = sock.id === team.captainId;
        }
      }

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'team:set-captain',
          actor: nickname ?? teamId,
          payload: {
            teamId, teamName: team.name,
            previousCaptain: nickname,
            newCaptain: target.nickname,
            newCaptainSocketId: target.socketId
          }
        });
      }

      await persistState(code, s);
      broadcastState(io, code, s);
      cb?.({ ok: true, teamId: team.id, captainId: team.captainId });
    });

    socket.on('team:leave', async ({ code }: { code: string }, cb?: any) => {
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      if (s.phase !== 'lobby' && s.phase !== 'build') return cb?.({ error: 'game_started' });

      const { teamId, nickname } = (socket.data as any) || {};
      const team = s.teams.find(t => t.id === teamId);
      if (!team) return cb?.({ error: 'no_team' });

      if (team.captainId === socket.id) {
        const others = (team.players || []).filter(p => p.socketId !== socket.id);
        if (others.length === 0) {
          s.teams = s.teams.filter(t => t.id !== team.id);
        } else {
          return cb?.({ error: 'captain_must_transfer' });
        }
      } else {
        if (team.players) {
          team.players = team.players.filter(p => p.socketId !== socket.id);
        }
      }

      socket.data = { ...(socket.data as any), teamId: undefined, isCaptain: false };

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'team:leave',
          actor: nickname ?? socket.id,
          payload: { teamId, teamName: team.name, phase: s.phase }
        });
      }

      await persistState(code, s);
      broadcastState(io, code, s);
      cb?.({ ok: true });
    });

    // ============================================================
    // CUSTOM: КОНСТРУКТОР
    // ============================================================

    socket.on('custom:set-setup', async (
      { code, setup }: { code: string; setup: E.CustomSetup },
      cb?: any
    ) => {
      const s = await loadSession(code);
      if (!s || !s.isCustom || s.phase !== 'lobby') return cb?.({ error: 'not_custom_lobby' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });

      s.customSetup = {
        type: String(setup?.type || '').slice(0, 60),
        victim: String(setup?.victim || '').slice(0, 60),
        weapon: String(setup?.weapon || '').slice(0, 60),
        place: String(setup?.place || '').slice(0, 60),
        time: String(setup?.time || '').slice(0, 20),
        details: String(setup?.details || '').slice(0, 200)
      };

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'custom:set-setup', actor: 'host',
          payload: s.customSetup
        });
      }

      await persistState(code, s);
      broadcastState(io, code, s);
      cb?.({ ok: true });
    });

    socket.on('custom:set-config', async (
      { code, totalRounds, roundDurationSec }: {
        code: string;
        totalRounds?: number;
        roundDurationSec?: number;
      },
      cb?: any
    ) => {
      const s = await loadSession(code);
      if (!s || !s.isCustom || s.phase !== 'lobby') return cb?.({ error: 'not_custom_lobby' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });

      if (typeof totalRounds === 'number') {
        s.totalRounds = Math.max(1, Math.min(5, Math.floor(totalRounds)));
      }
      if (typeof roundDurationSec === 'number') {
        s.roundDurationSec = Math.max(E.MIN_ROUND_DURATION_SEC, Math.min(1800, Math.floor(roundDurationSec)));
      }

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'custom:set-config', actor: 'host',
          payload: { totalRounds: s.totalRounds, roundDurationSec: s.roundDurationSec }
        });
      }

      await persistState(code, s);
      broadcastState(io, code, s);
      cb?.({ ok: true });
    });

    socket.on('custom:submit-card', async (
      { code, card }: { code: string; card: Partial<E.CustomPlayerCard> },
      cb?: any
    ) => {
      const s = await loadSession(code);
      if (!s || !s.isCustom || s.phase !== 'build') return cb?.({ error: 'not_build' });

      const { teamId, nickname } = (socket.data as any) || {};
      if (!teamId) return cb?.({ error: 'no_team' });

      if (!s.customCards) s.customCards = [];

      const ownerName =
        nickname && card && (card as any).ownerName
          ? String((card as any).ownerName).slice(0, 24)
          : (nickname ?? 'Unknown');
      const targetName = (card as any)?.ownerName ? ownerName : (nickname ?? 'Unknown');

      const newCard: E.CustomPlayerCard = {
        teamId,
        name: targetName,
        role: String(card?.role || '').slice(0, 40),
        hook: String(card?.hook || '').slice(0, 90),
        motive: String(card?.motive || '').slice(0, 140),
        alibi: String(card?.alibi || '').slice(0, 140),
        location: String(card?.location || '').slice(0, 30),
        partner: String(card?.partner || 'Один').slice(0, 30)
      };

      const idx = s.customCards.findIndex(c => c.teamId === teamId && c.name === newCard.name);
      if (idx >= 0) s.customCards[idx] = newCard;
      else s.customCards.push(newCard);

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'custom:submit-card', actor: nickname ?? teamId,
          payload: { teamId, cardName: newCard.name, totalCards: s.customCards.length }
        });
      }

      await persistState(code, s);
      broadcastState(io, code, s);
      cb?.({ ok: true, totalCards: s.customCards.length });
    });

    socket.on('custom:set-card', async (
      { code, name, patch }: { code: string; name: string; patch: Partial<E.CustomPlayerCard> },
      cb?: any
    ) => {
      const s = await loadSession(code);
      if (!s || !s.isCustom || s.phase !== 'build') return cb?.({ error: 'not_build' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });

      if (!s.customCards) s.customCards = [];
      const idx = s.customCards.findIndex(c => c.name === name);
      if (idx < 0) return cb?.({ error: 'card_not_found' });
      s.customCards[idx] = { ...s.customCards[idx], ...patch } as E.CustomPlayerCard;

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'custom:set-card', actor: 'host',
          payload: { name, patch }
        });
      }

      await persistState(code, s);
      broadcastState(io, code, s);
      cb?.({ ok: true });
    });

    socket.on('custom:start', async ({ code }: { code: string }, cb?: any) => {
      const s = await loadSession(code);
      if (!s || !s.isCustom || s.phase !== 'build') return cb?.({ error: 'not_build' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });
      if (!s.customSetup) return cb?.({ error: 'no_setup' });
      if ((s.customCards?.length ?? 0) < 2) return cb?.({ error: 'need_cards' });

      const ns = E.nextPhase({ ...s, phase: 'build' });
      sessions.set(code, ns);
      stopClueTimer(code);
      stopVotingTimer(code);

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (dbS) {
        await log({
          sessionId: dbS.id, code, event: 'custom:start', actor: 'host',
          payload: {
            totalRounds: ns.totalRounds,
            roundDurationSec: ns.roundDurationSec,
            cards: ns.customCards?.length ?? 0,
            killerId: ns.scenarioData?.killerId
          }
        });
      }

      await persistState(code, ns);
      broadcastState(io, code, ns);
      cb?.({ ok: true, state: E.publicState(ns, { revealSolution: false }) });
    });

    // ============================================================
    // TRACE
    // ============================================================

    socket.on('client:trace', async (payload: { code: string; event: string; data?: any }) => {
      const { code, event, data } = payload || ({} as any);
      if (typeof code !== 'string' || typeof event !== 'string') return;
      // Защита от спама логами: не больше 60 trace-событий в минуту
      // и не больше 4 КБ полезной нагрузки на событие.
      const now = Date.now();
      const w = (socket.data.traceWindow as any) || { start: now, count: 0 };
      if (now - w.start > 60_000) {
        w.start = now;
        w.count = 0;
      }
      w.count += 1;
      socket.data.traceWindow = w;
      if (w.count > 60) return;
      const safeEvent = event.slice(0, 64);
      let safeData: any = {};
      try {
        const raw = JSON.stringify(data ?? {});
        if (raw.length > 4096) return;
        safeData = JSON.parse(raw);
      } catch {
        return;
      }

      const dbS = await prisma.gameSession.findUnique({ where: { code } });
      if (!dbS) return;
      const { nickname, teamId, isCaptain } = (socket.data as any) || {};
      await log({
        sessionId: dbS.id, code, event: 'client:' + safeEvent,
        actor: nickname ?? socket.id,
        payload: { ...(safeData || {}), teamId, isCaptain, socketId: socket.id }
      });
    });

    // ============================================================
    // DISCONNECT
    // ============================================================

    socket.on('disconnect', () => {
      connectedSockets = Math.max(0, connectedSockets - 1);
      console.log('[socket] disconnected', socket.id);
      // не удаляем игрока — он может переподключиться по nickname
    });
  });
}

// ============================================================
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
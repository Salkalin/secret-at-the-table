import { Server } from 'socket.io';
import { prisma } from './db.js';
import * as E from './engine.js';
import { log } from './log.js';
import { deleteCachedSession, redisEnabled } from './redis.js';
import {
  customConfigSchema,
  customSetCardSchema,
  customSetupSchema,
  customSubmitCardSchema,
  hostActionSchema,
  hostClaimSchema,
  injectClueSchema,
  playerJoinSchema,
  screenJoinSchema,
  setCaptainSchema,
  teamVoteSchema,
  traceSchema
} from '../shared/contracts.js';
import {
  broadcastState,
  dbSessionId,
  decConnectedSockets,
  ensurePlayerToken,
  ensureSessionRuntime,
  findPlayerByToken,
  grantHostAccess,
  hasHostAccess,
  hasHostKey,
  incConnectedSockets,
  loadSession,
  maskIp,
  newPlayerToken,
  persistState,
  playerRole,
  sessions,
  startClueTimer,
  startSessionSweeper,
  startVotingTimer,
  stopClueTimer,
  stopVotingTimer
} from './realtime.js';

export function attachSocket(io: Server) {
  startSessionSweeper();
  io.on('connection', socket => {
    incConnectedSockets();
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

    socket.on('screen:join', async (raw: any, cb?: any) => {
      const parsed = screenJoinSchema.safeParse(raw);
      if (!parsed.success) return cb?.({ error: 'bad_request' });
      const { code, hostKey } = parsed.data;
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

    socket.on('host:claim', async (raw: any, cb?: any) => {
      const parsed = hostClaimSchema.safeParse(raw);
      if (!parsed.success) return cb?.({ error: 'bad_request' });
      const { code, hostKey } = parsed.data;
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

    socket.on('session:watch', async (raw: any, cb?: any) => {
      const parsed = hostActionSchema.safeParse(raw);
      if (!parsed.success) return cb?.({ error: 'bad_request' });
      const { code } = parsed.data;
      const s = await loadSession(code);
      if (!s) return cb?.({ error: 'not_found' });
      socket.join(`watch:${code}`);
      ensureSessionRuntime(io, code);

      cb?.({ state: E.publicState(s, { revealSolution: false }) });
    });

    socket.on('session:unwatch', ({ code }: { code: string }) => {
      socket.leave(`watch:${code}`);
    });

    socket.on('player:join', async (raw: any, cb?: any) => {
      const v = playerJoinSchema.safeParse(raw);
      if (!v.success) return cb?.({ error: 'bad_request' });
      const payload = v.data;
      const { code, wantCaptain, reconnectTeamId } = payload;
      const nickname = payload.nickname;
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

    socket.on('host:advance', async (raw: any, cb?: any) => {
      const parsed = hostActionSchema.safeParse(raw);
      if (!parsed.success) return cb?.({ error: 'bad_request' });
      const { code } = parsed.data;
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

    socket.on('host:prev', async (raw: any, cb?: any) => {
      const parsed = hostActionSchema.safeParse(raw);
      if (!parsed.success) return cb?.({ error: 'bad_request' });
      const { code } = parsed.data;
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

    socket.on('host:reset', async (raw: any, cb?: any) => {
      const parsed = hostActionSchema.safeParse(raw);
      if (!parsed.success) return cb?.({ error: 'bad_request' });
      const { code } = parsed.data;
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

    socket.on('host:toggle-pause', async (raw: any, cb?: any) => {
      const parsed = hostActionSchema.safeParse(raw);
      if (!parsed.success) return cb?.({ error: 'bad_request' });
      const { code } = parsed.data;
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

    socket.on('host:inject-clue', async (raw: any, cb?: any) => {
      const v = injectClueSchema.safeParse(raw);
      if (!v.success) return cb?.({ error: 'bad_request' });
      const { code, clue } = v.data;
      const s = await loadSession(code);
      if (!s || !s.isCustom) return cb?.({ error: 'not_custom' });
      if (!hasHostAccess(socket, code)) return cb?.({ error: 'forbidden' });
      if (s.phase !== 'discussion' && s.phase !== 'story' && s.phase !== 'reveal') {
        return cb?.({ error: 'not_discussion' });
      }
      if (!clue.desc || !clue.desc.trim()) return cb?.({ error: 'empty' });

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

    socket.on('host:close', async (raw: any, cb?: any) => {
      const parsed = hostActionSchema.safeParse(raw);
      if (!parsed.success) return cb?.({ error: 'bad_request' });
      const { code } = parsed.data;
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

    socket.on('team:vote', async (raw: any, cb?: any) => {
      const v = teamVoteSchema.safeParse(raw);
      if (!v.success) return cb?.({ error: 'bad_request' });
      const { code, suspectId } = v.data;
      const s = await loadSession(code);
      if (!s || s.phase !== 'voting') return cb?.({ error: 'not_voting' });
      const { teamId, nickname } = (socket.data as any) || {};
      if (!teamId) return cb?.({ error: 'no_team' });
      const team = s.teams.find(t => t.id === teamId);
      if (!team) return cb?.({ error: 'no_team' });
      if ((s.eliminatedTeamIds || []).includes(teamId)) return cb?.({ error: 'eliminated' });
      if (!s.isCustom && !(socket.data as any).isCaptain) return cb?.({ error: 'not_captain' });
      if (!E.scenarioOf(s).suspects.some(x => x.id === suspectId)) {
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

    socket.on('team:set-captain', async (raw: any, cb?: any) => {
      const v = setCaptainSchema.safeParse(raw);
      if (!v.success) return cb?.({ error: 'bad_request' });
      const { code, newCaptainSocketId } = v.data;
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

    socket.on('team:leave', async (raw: any, cb?: any) => {
      const parsed = hostActionSchema.safeParse(raw);
      if (!parsed.success) return cb?.({ error: 'bad_request' });
      const { code } = parsed.data;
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

    socket.on('custom:set-setup', async (raw: any, cb?: any) => {
      const v = customSetupSchema.safeParse(raw);
      if (!v.success) return cb?.({ error: 'bad_request' });
      const { code, setup } = v.data;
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

    socket.on('custom:set-config', async (raw: any, cb?: any) => {
      const v = customConfigSchema.safeParse(raw);
      if (!v.success) return cb?.({ error: 'bad_request' });
      const { code, totalRounds, roundDurationSec } = v.data;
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

    socket.on('custom:submit-card', async (raw: any, cb?: any) => {
      const v = customSubmitCardSchema.safeParse(raw);
      if (!v.success) return cb?.({ error: 'bad_request' });
      const { code, card } = v.data;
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

    socket.on('custom:set-card', async (raw: any, cb?: any) => {
      const v = customSetCardSchema.safeParse(raw);
      if (!v.success) return cb?.({ error: 'bad_request' });
      const { code, name, patch } = v.data;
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

    socket.on('custom:start', async (raw: any, cb?: any) => {
      const parsed = hostActionSchema.safeParse(raw);
      if (!parsed.success) return cb?.({ error: 'bad_request' });
      const { code } = parsed.data;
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

    socket.on('client:trace', async (raw: any) => {
      const v = traceSchema.safeParse(raw);
      if (!v.success) return;
      const { code, data } = v.data;
      const event = v.data.event;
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
      decConnectedSockets();
      console.log('[socket] disconnected', socket.id);
      // не удаляем игрока — он может переподключиться по nickname
    });
  });
}

// ============================================================

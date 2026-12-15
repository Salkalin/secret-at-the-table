import { test, expect, request as pwRequest } from '@playwright/test';
import { io, Socket } from 'socket.io-client';

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const ROUND_SEC = Math.max(1, Number(process.env.MIN_ROUND_DURATION_SEC || 2));

function connectSocket(): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { transports: ['websocket'], forceNew: true });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}

function emit<T = any>(s: Socket, event: string, payload: any): Promise<T> {
  return new Promise(resolve => s.emit(event, payload, resolve));
}

async function adminContext() {
  const ctx = await pwRequest.newContext({ baseURL: BASE });
  const login = await ctx.post('/api/login', {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }
  });
  expect(login.ok(), await login.text()).toBeTruthy();
  return ctx;
}

async function createSession(
  admin: Awaited<ReturnType<typeof pwRequest.newContext>>,
  body: any
) {
  const res = await admin.post('/api/host/sessions', { data: body });
  expect(res.ok(), await res.text()).toBeTruthy();
  return res.json() as Promise<{
    code: string;
    hostKey: string;
    joinKey: string;
    id: string;
  }>;
}

test('playerToken: нельзя перехватить капитана, токен восстанавливает команду', async () => {
  const admin = await adminContext();
  const session = await createSession(admin, { scenarioId: 'dinner' });

  const host = await connectSocket();
  const hostJoin = await emit(host, 'screen:join', {
    code: session.code,
    hostKey: session.hostKey
  });
  expect(hostJoin.isHost).toBe(true);

  const p1 = await connectSocket();
  const join = await emit(p1, 'player:join', {
    code: session.code,
    nickname: 'Капитан',
    wantCaptain: true,
    joinKey: session.joinKey
  });
  expect(join.playerToken).toBeTruthy();
  expect(join.teamId).toBeTruthy();

  const attacker = await connectSocket();
  const hijack = await emit(attacker, 'player:join', {
    code: session.code,
    nickname: 'Капитан',
    wantCaptain: false,
    reconnectTeamId: join.teamId,
    joinKey: session.joinKey
  });
  expect(hijack.error).toBe('name_taken');

  const p2 = await connectSocket();
  const restored = await emit(p2, 'player:join', {
    code: session.code,
    nickname: 'ЛюбойНик',
    wantCaptain: false,
    playerToken: join.playerToken
  });
  expect(restored.teamId).toBe(join.teamId);
  expect(restored.isCaptain).toBe(true);

  await emit(host, 'host:close', { code: session.code });
  host.close();
  p1.close();
  p2.close();
  attacker.close();
  await admin.dispose();
});

test('refresh/revocation: refresh работает, блокировка и смена пароля отзывают токены', async () => {
  const admin = await adminContext();
  const unique = Date.now();
  const email = `e2e-host-${unique}@test.local`;
  const password = 'test-pass-12345';

  const created = await admin.post('/api/admin/hosts', {
    data: { email, password }
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const hostUser = await created.json();

  const hostApi = await pwRequest.newContext({ baseURL: BASE });
  const login = await hostApi.post('/api/login', { data: { email, password } });
  expect(login.ok()).toBeTruthy();

  const me1 = await hostApi.get('/api/me');
  expect(me1.status()).toBe(200);

  const refreshed = await hostApi.post('/api/auth/refresh');
  expect(refreshed.status()).toBe(200);

  // Блокировка отзывает access и refresh
  await admin.post(`/api/admin/hosts/${hostUser.id}/toggle`);
  expect((await hostApi.get('/api/me')).status()).toBe(401);
  expect((await hostApi.post('/api/auth/refresh')).status()).toBe(401);

  // Разблокируем, логинимся, меняем пароль — старые токены мертвы
  await admin.post(`/api/admin/hosts/${hostUser.id}/toggle`);
  const login2 = await hostApi.post('/api/login', { data: { email, password } });
  expect(login2.ok()).toBeTruthy();
  const patched = await admin.patch(`/api/admin/hosts/${hostUser.id}`, {
    data: { password: 'new-pass-67890' }
  });
  expect(patched.ok()).toBeTruthy();
  expect((await hostApi.get('/api/me')).status()).toBe(401);

  const newLogin = await hostApi.post('/api/login', {
    data: { email, password: 'new-pass-67890' }
  });
  expect(newLogin.ok()).toBeTruthy();
  expect((await hostApi.get('/api/me')).status()).toBe(200);

  await admin.delete(`/api/admin/hosts/${hostUser.id}`);
  await hostApi.dispose();
  await admin.dispose();
});

test('custom: карточки, reveal, story и авто-переход обсуждения в голосование', async () => {
  const admin = await adminContext();
  const session = await createSession(admin, {
    isCustom: true,
    totalRounds: 2,
    roundDurationSec: ROUND_SEC
  });
  const host = await connectSocket();
  const hostJoin = await emit(host, 'screen:join', {
    code: session.code,
    hostKey: session.hostKey
  });
  expect(hostJoin.isHost).toBe(true);

  const setup = await emit(host, 'custom:set-setup', {
    code: session.code,
    setup: {
      type: 'Убийство',
      victim: 'Гость',
      weapon: 'Нож',
      place: 'Кухня',
      time: '23:00',
      details: ''
    }
  });
  expect(setup.ok).toBe(true);

  const toBuild = await emit(host, 'host:advance', { code: session.code });
  expect(toBuild.state.phase).toBe('build');
  expect(toBuild.state.joinKey).toBe(session.joinKey);

  const makePlayer = async (nickname: string, role: string) => {
    const s = await connectSocket();
    const joined = await emit(s, 'player:join', {
      code: session.code,
      nickname,
      wantCaptain: false,
      joinKey: session.joinKey
    });
    expect(joined.playerToken).toBeTruthy();
    const card = await emit(s, 'custom:submit-card', {
      code: session.code,
      card: {
        role,
        hook: 'Хук ' + nickname,
        motive: 'Мотив ' + nickname,
        alibi: 'Алиби ' + nickname,
        location: 'Кухня',
        partner: 'Один'
      }
    });
    expect(card.ok).toBe(true);
    return s;
  };
  const p1 = await makePlayer('Игрок 1', 'Шеф');
  const p2 = await makePlayer('Игрок 2', 'Официант');

  const toReveal = await emit(host, 'host:advance', { code: session.code });
  expect(toReveal.state.phase).toBe('reveal');
  const toStory = await emit(host, 'host:advance', { code: session.code });
  expect(toStory.state.phase).toBe('story');

  const votingPromise = new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('auto-advance timeout')), 15000);
    const onState = (st: any) => {
      if (st.phase === 'voting') {
        clearTimeout(timer);
        host.off('state', onState);
        resolve(st);
      }
    };
    host.on('state', onState);
  });
  const toDiscussion = await emit(host, 'host:advance', { code: session.code });
  expect(toDiscussion.state.phase).toBe('discussion');
  const votingState = await votingPromise;
  expect(votingState.phase).toBe('voting');

  await emit(host, 'host:close', { code: session.code });
  host.close();
  p1.close();
  p2.close();
  await admin.dispose();
});

test('нагрузка: 8 команд заходят, голосуют и получают итоги', async () => {
  const admin = await adminContext();
  const session = await createSession(admin, { scenarioId: 'dinner' });
  const host = await connectSocket();
  const hostJoin = await emit(host, 'screen:join', {
    code: session.code,
    hostKey: session.hostKey
  });
  expect(hostJoin.isHost).toBe(true);

  const players: Socket[] = [];
  for (let i = 1; i <= 8; i++) {
    const s = await connectSocket();
    const joined = await emit(s, 'player:join', {
      code: session.code,
      nickname: `Команда ${i}`,
      wantCaptain: true,
      joinKey: session.joinKey
    });
    expect(joined.isCaptain).toBe(true);
    players.push(s);
  }

  await emit(host, 'host:advance', { code: session.code }); // intro
  await emit(host, 'host:advance', { code: session.code }); // story
  await emit(host, 'host:advance', { code: session.code }); // discussion
  const voting = await emit(host, 'host:advance', { code: session.code });
  expect(voting.state.phase).toBe('voting');

  for (const s of players) {
    const res = await emit(s, 'team:vote', {
      code: session.code,
      suspectId: 's3'
    });
    expect(res.ok).toBe(true);
  }

  const results = await emit(host, 'host:advance', { code: session.code });
  expect(results.state.phase).toBe('results');
  expect(results.state.lastResult.perTeam.length).toBe(8);
  expect(results.state.lastResult.correctTeamIds.length).toBe(8);

  await emit(host, 'host:close', { code: session.code });
  host.close();
  players.forEach(p => p.close());
  await admin.dispose();
});

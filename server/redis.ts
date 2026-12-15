import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import * as E from './engine.js';

const REDIS_URL = process.env.REDIS_URL || '';
export const redisEnabled = Boolean(REDIS_URL);

let client: Redis | null = null;

export function getRedis(): Redis | null {
  if (!REDIS_URL) return null;
  if (!client) {
    client = new Redis(REDIS_URL, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true
    });
    client.on('error', err => {
      console.error('[redis] error', err.message);
    });
  }
  return client;
}

/** Отдельное соединение для Socket.IO pub/sub adapter. */
export function duplicateRedis(): Redis | null {
  const base = getRedis();
  if (!base) return null;
  const dup = base.duplicate();
  dup.on('error', err => {
    console.error('[redis] adapter error', err.message);
  });
  return dup;
}

const sessionKey = (code: string) => `sat:session:${code}`;

export async function getCachedSession(code: string): Promise<E.GameState | null> {
  const r = getRedis();
  if (!r) return null;
  try {
    const raw = await r.get(sessionKey(code));
    if (!raw) return null;
    return E.migrateState(JSON.parse(raw));
  } catch (e) {
    console.error('[redis] get session failed', e);
    return null;
  }
}

export async function setCachedSession(
  code: string,
  state: E.GameState,
  ttlSeconds: number
): Promise<void> {
  const r = getRedis();
  if (!r) return;
  try {
    await r.set(
      sessionKey(code),
      JSON.stringify(state),
      'EX',
      Math.max(60, Math.floor(ttlSeconds))
    );
  } catch (e) {
    console.error('[redis] set session failed', e);
  }
}

export async function deleteCachedSession(code: string): Promise<void> {
  const r = getRedis();
  if (!r) return;
  try {
    await r.del(sessionKey(code));
  } catch (e) {
    console.error('[redis] delete session failed', e);
  }
}

/** Распределённая блокировка для таймеров между инстансами. */
export async function acquireLock(
  key: string,
  ttlMs: number
): Promise<string | null> {
  const r = getRedis();
  if (!r) return 'local';
  try {
    const token = randomUUID();
    const res = await r.set(`sat:lock:${key}`, token, 'PX', ttlMs, 'NX');
    return res === 'OK' ? token : null;
  } catch (e) {
    console.error('[redis] lock failed', e);
    return 'local';
  }
}

export async function releaseLock(key: string, token: string): Promise<void> {
  const r = getRedis();
  if (!r || token === 'local') return;
  try {
    await r.eval(
      `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`,
      1,
      `sat:lock:${key}`,
      token
    );
  } catch (e) {
    console.error('[redis] unlock failed', e);
  }
}

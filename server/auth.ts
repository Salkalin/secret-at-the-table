import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { prisma } from './db.js';

const SECRET =
  process.env.JWT_SECRET ||
  (process.env.NODE_ENV === 'production' ? '' : 'dev-secret');

if (
  !SECRET ||
  (process.env.NODE_ENV === 'production' &&
    (SECRET.length < 32 || SECRET === 'please-change-me-in-production'))
) {
  throw new Error('JWT_SECRET must be a long random value in production');
}

const ACCESS_COOKIE = 'mt_token';
const REFRESH_COOKIE = 'mt_refresh';
const ACCESS_MAX_AGE = 30 * 60; // 30 минут
const REFRESH_MAX_AGE = 30 * 24 * 60 * 60; // 30 дней

export type Role = 'ADMIN' | 'HOST' | 'PLAYER';
export type JwtPayload = { uid: string; role: Role; ver?: number; typ?: string };

export const hashPassword = (pw: string) => argon2.hash(pw);
export const verifyPassword = (hash: string, pw: string) => argon2.verify(hash, pw);

const isSecureCookie = () =>
  process.env.COOKIE_SECURE === 'true' ||
  (process.env.PUBLIC_URL || '').startsWith('https://');

const cookieBase = () => ({
  httpOnly: true,
  secure: isSecureCookie(),
  sameSite: 'lax' as const,
  path: '/'
});

const signAccessToken = (payload: JwtPayload) =>
  jwt.sign({ ...payload, typ: 'access' }, SECRET, { expiresIn: '30m' });

const signRefreshToken = (payload: JwtPayload) =>
  jwt.sign({ ...payload, typ: 'refresh' }, SECRET, { expiresIn: '30d' });

export const verifyToken = (token: string): JwtPayload | null => {
  try {
    return jwt.verify(token, SECRET) as JwtPayload;
  } catch {
    return null;
  }
};

/** Выдаёт короткий access-cookie и долгий refresh-cookie. */
export const issueAuthCookies = (reply: any, user: { id: string; role: Role; tokenVersion: number }) => {
  const payload: JwtPayload = {
    uid: user.id,
    role: user.role,
    ver: user.tokenVersion
  };
  reply.setCookie(ACCESS_COOKIE, signAccessToken(payload), {
    ...cookieBase(),
    maxAge: ACCESS_MAX_AGE
  });
  reply.setCookie(REFRESH_COOKIE, signRefreshToken(payload), {
    ...cookieBase(),
    maxAge: REFRESH_MAX_AGE
  });
};

export const clearAuthCookie = (reply: any) => {
  reply.clearCookie(ACCESS_COOKIE, { path: '/' });
  reply.clearCookie(REFRESH_COOKIE, { path: '/' });
};

/** Синхронно декодирует access-token из cookie (без проверки БД). */
export const getAuthFromCookie = (req: any): JwtPayload | null => {
  const t = req.cookies?.[ACCESS_COOKIE];
  if (!t) return null;
  const payload = verifyToken(t);
  if (!payload || payload.typ !== 'access') return null;
  return payload;
};

/**
 * Полная проверка сессии: подпись, срок, active, expiresAt,
 * tokenVersion (отзыв при смене пароля/блокировке) и актуальная роль.
 */
export const getActiveAuth = async (req: any): Promise<JwtPayload | null> => {
  const auth = getAuthFromCookie(req);
  if (!auth) return null;
  const user = await prisma.user.findUnique({
    where: { id: auth.uid },
    select: { id: true, role: true, active: true, expiresAt: true, tokenVersion: true }
  });
  if (!user || !user.active) return null;
  if (user.expiresAt && user.expiresAt < new Date()) return null;
  if (typeof auth.ver !== 'number' || auth.ver !== user.tokenVersion) return null;
  if (user.role !== auth.role) return null;
  return { uid: user.id, role: user.role as Role, ver: user.tokenVersion };
};

/** Обновляет access/refresh cookies по refresh-cookie. */
export const refreshAuth = async (req: any, reply: any): Promise<JwtPayload | null> => {
  const token = req.cookies?.[REFRESH_COOKIE];
  const payload = token ? verifyToken(token) : null;
  if (!payload || payload.typ !== 'refresh') {
    clearAuthCookie(reply);
    return null;
  }
  const user = await prisma.user.findUnique({
    where: { id: payload.uid },
    select: { id: true, role: true, active: true, expiresAt: true, tokenVersion: true }
  });
  if (
    !user ||
    !user.active ||
    (user.expiresAt && user.expiresAt < new Date()) ||
    typeof payload.ver !== 'number' ||
    payload.ver !== user.tokenVersion ||
    user.role !== payload.role
  ) {
    clearAuthCookie(reply);
    return null;
  }
  issueAuthCookies(reply, {
    id: user.id,
    role: user.role as Role,
    tokenVersion: user.tokenVersion
  });
  return { uid: user.id, role: user.role as Role, ver: user.tokenVersion };
};

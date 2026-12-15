import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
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
export type JwtPayload = {
  uid: string;
  role: Role;
  ver?: number;
  typ?: string;
  /** jti refresh-сессии, с которой связан токен */
  sid?: string;
};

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

export const clearAuthCookie = (reply: any) => {
  reply.clearCookie(ACCESS_COOKIE, { path: '/' });
  reply.clearCookie(REFRESH_COOKIE, { path: '/' });
};

/** Создаёт запись refresh-сессии и выдаёт access + refresh cookies. */
export const issueAuthSession = async (
  req: any,
  reply: any,
  user: { id: string; role: Role; tokenVersion: number }
) => {
  const jti = randomUUID();
  const expiresAt = new Date(Date.now() + REFRESH_MAX_AGE * 1000);

  // Чистим истёкшие сессии пользователя, чтобы таблица не росла бесконечно.
  await prisma.refreshSession
    .deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } })
    .catch(() => {});

  await prisma.refreshSession.create({
    data: {
      userId: user.id,
      jti,
      expiresAt,
      userAgent: String(req.headers?.['user-agent'] || '').slice(0, 200) || null,
      ip: req.ip || null
    }
  });

  const payload: JwtPayload = {
    uid: user.id,
    role: user.role,
    ver: user.tokenVersion,
    sid: jti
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
 * tokenVersion и статус refresh-сессии (отзыв при logout/смене пароля).
 */
export const getActiveAuth = async (req: any): Promise<JwtPayload | null> => {
  const auth = getAuthFromCookie(req);
  if (!auth || !auth.sid) return null;
  const user = await prisma.user.findUnique({
    where: { id: auth.uid },
    select: { id: true, role: true, active: true, expiresAt: true, tokenVersion: true }
  });
  if (!user || !user.active) return null;
  if (user.expiresAt && user.expiresAt < new Date()) return null;
  if (typeof auth.ver !== 'number' || auth.ver !== user.tokenVersion) return null;
  if (user.role !== auth.role) return null;

  const session = await prisma.refreshSession.findUnique({
    where: { jti: auth.sid },
    select: { userId: true, revokedAt: true, expiresAt: true }
  });
  if (
    !session ||
    session.userId !== user.id ||
    session.revokedAt ||
    session.expiresAt < new Date()
  ) {
    return null;
  }
  return { uid: user.id, role: user.role as Role, ver: user.tokenVersion, sid: auth.sid };
};

async function revokeAllUserSessions(userId: string) {
  await prisma.$transaction([
    prisma.refreshSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() }
    }),
    prisma.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } }
    })
  ]);
}

/** Обновляет access/refresh cookies по refresh-cookie с ротацией сессии. */
export const refreshAuth = async (req: any, reply: any): Promise<JwtPayload | null> => {
  const token = req.cookies?.[REFRESH_COOKIE];
  const payload = token ? verifyToken(token) : null;
  if (!payload || payload.typ !== 'refresh' || !payload.sid) {
    clearAuthCookie(reply);
    return null;
  }

  const session = await prisma.refreshSession.findUnique({
    where: { jti: payload.sid }
  });
  if (!session || session.userId !== payload.uid) {
    clearAuthCookie(reply);
    return null;
  }

  // Повторное использование уже отозванного refresh-токена — признак кражи.
  if (session.revokedAt) {
    await revokeAllUserSessions(session.userId).catch(() => {});
    clearAuthCookie(reply);
    return null;
  }
  if (session.expiresAt < new Date()) {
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

  // Ротация: старая сессия отзывается, выдаётся новая пара токенов.
  await prisma.refreshSession.update({
    where: { id: session.id },
    data: { revokedAt: new Date() }
  });
  await issueAuthSession(req, reply, {
    id: user.id,
    role: user.role as Role,
    tokenVersion: user.tokenVersion
  });
  return { uid: user.id, role: user.role as Role, ver: user.tokenVersion };
};

/** Выход: отзывает текущую refresh-сессию и очищает cookies. */
export const logout = async (req: any, reply: any) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  const payload = token ? verifyToken(token) : null;
  if (payload?.typ === 'refresh' && payload.sid) {
    await prisma.refreshSession
      .updateMany({
        where: { jti: payload.sid, revokedAt: null },
        data: { revokedAt: new Date() }
      })
      .catch(() => {});
  }
  clearAuthCookie(reply);
};

/** Выход со всех устройств: отзывает все сессии и инвалидирует токены. */
export const logoutAll = async (req: any, reply: any) => {
  const auth = await getActiveAuth(req);
  if (auth) await revokeAllUserSessions(auth.uid);
  clearAuthCookie(reply);
};

export const changePassword = async (
  req: any,
  reply: any,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: true } | { error: string }> => {
  const auth = await getActiveAuth(req);
  if (!auth) return { error: 'unauthorized' };
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
    return { error: 'weak_password' };
  }
  const user = await prisma.user.findUnique({ where: { id: auth.uid } });
  if (!user) return { error: 'unauthorized' };
  const ok = await verifyPassword(user.password, typeof currentPassword === 'string' ? currentPassword : '');
  if (!ok) return { error: 'bad_current_password' };

  const hash = await hashPassword(newPassword);
  const updated = await prisma.$transaction(async tx => {
    await tx.refreshSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    return tx.user.update({
      where: { id: user.id },
      data: { password: hash, tokenVersion: { increment: 1 } }
    });
  });
  await issueAuthSession(req, reply, {
    id: updated.id,
    role: updated.role as Role,
    tokenVersion: updated.tokenVersion
  });
  return { ok: true };
};

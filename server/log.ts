import { prisma } from './db.js';

export type Level = 'info' | 'warn' | 'error';
export type LogArgs = {
  sessionId: string;
  code: string;
  level?: Level;
  event: string;
  actor?: string | null;
  payload?: any;
};

export async function log(args: LogArgs) {
  try {
    await prisma.gameLog.create({
      data: {
        sessionId: args.sessionId,
        code: args.code,
        level: args.level ?? 'info',
        event: args.event,
        actor: args.actor ?? null,
        payload: args.payload ?? undefined
      }
    });
  } catch (e) {
    console.error('[log] failed', e);
  }
}

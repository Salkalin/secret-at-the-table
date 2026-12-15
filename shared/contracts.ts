import { z } from 'zod';

export const zCode = z.string().min(4).max(12);

export const screenJoinSchema = z.object({
  code: zCode,
  hostKey: z.string().max(128).optional()
});

export const hostClaimSchema = z.object({
  code: zCode,
  hostKey: z.string().max(128).optional()
});

export const sessionWatchSchema = z.object({ code: zCode });

export const playerJoinSchema = z.object({
  code: zCode,
  nickname: z.string().trim().min(1).max(32),
  wantCaptain: z.boolean().optional().default(false),
  reconnectTeamId: z.string().max(64).optional(),
  targetTeamId: z.string().max(64).optional(),
  joinKey: z.string().max(128).optional(),
  playerToken: z.string().max(128).optional()
});

export const hostActionSchema = z.object({ code: zCode });

export const injectClueSchema = z.object({
  code: zCode,
  clue: z.object({
    name: z.string().max(120).optional(),
    desc: z.string().min(1).max(2000),
    icon: z.string().max(60).optional(),
    type: z.string().max(40).optional()
  })
});

export const teamVoteSchema = z.object({
  code: zCode,
  suspectId: z.string().min(1).max(32)
});

export const setCaptainSchema = z.object({
  code: zCode,
  newCaptainSocketId: z.string().min(1).max(64)
});

export const customSetupSchema = z.object({
  code: zCode,
  setup: z.object({
    type: z.string().max(60).optional(),
    victim: z.string().max(60).optional(),
    weapon: z.string().max(60).optional(),
    place: z.string().max(60).optional(),
    time: z.string().max(20).optional(),
    details: z.string().max(200).optional()
  })
});

export const customConfigSchema = z.object({
  code: zCode,
  totalRounds: z.number().int().min(1).max(5).optional(),
  roundDurationSec: z.number().int().min(1).max(1800).optional()
});

const cardFields = {
  role: z.string().max(500).optional(),
  hook: z.string().max(500).optional(),
  motive: z.string().max(500).optional(),
  alibi: z.string().max(500).optional(),
  location: z.string().max(120).optional(),
  partner: z.string().max(120).optional(),
  ownerName: z.string().max(64).optional()
};

export const customSubmitCardSchema = z.object({
  code: zCode,
  card: z.object(cardFields).partial()
});

export const customSetCardSchema = z.object({
  code: zCode,
  name: z.string().min(1).max(64),
  patch: z.object(cardFields).partial()
});

export const customStartSchema = z.object({ code: zCode });

export const traceSchema = z.object({
  code: zCode,
  event: z.string().min(1).max(100),
  data: z.any().optional()
});

export const partnerLeadSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(5).max(40),
  comment: z.string().max(1000).optional()
});

export type PlayerJoinPayload = z.infer<typeof playerJoinSchema>;
export type ScreenJoinPayload = z.infer<typeof screenJoinSchema>;

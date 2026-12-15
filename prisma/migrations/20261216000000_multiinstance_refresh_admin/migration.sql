-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('LOBBY', 'PLAYING', 'FINISHED', 'CLOSED');

-- Convert GameSession.status from text to enum without losing data
ALTER TABLE "GameSession" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "GameSession"
  ALTER COLUMN "status" TYPE "SessionStatus"
  USING (
    CASE UPPER("status")
      WHEN 'LOBBY' THEN 'LOBBY'
      WHEN 'PLAYING' THEN 'PLAYING'
      WHEN 'FINISHED' THEN 'FINISHED'
      WHEN 'CLOSED' THEN 'CLOSED'
      ELSE 'CLOSED'
    END
  )::"SessionStatus";
ALTER TABLE "GameSession" ALTER COLUMN "status" SET DEFAULT 'LOBBY';

-- Remove legacy unused tables (state lives in GameSession.state JSON)
DROP TABLE "Vote";
DROP TABLE "Player";
DROP TABLE "Team";

-- CreateTable RefreshSession
CREATE TABLE "RefreshSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jti" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "userAgent" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RefreshSession_jti_key" ON "RefreshSession"("jti");
CREATE INDEX "RefreshSession_userId_idx" ON "RefreshSession"("userId");
CREATE INDEX "RefreshSession_expiresAt_idx" ON "RefreshSession"("expiresAt");
ALTER TABLE "RefreshSession" ADD CONSTRAINT "RefreshSession_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable ScenarioEditHistory
CREATE TABLE "ScenarioEditHistory" (
    "id" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScenarioEditHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ScenarioEditHistory_scenarioId_createdAt_idx"
  ON "ScenarioEditHistory"("scenarioId", "createdAt");

-- AlterTable PartnerLead
ALTER TABLE "PartnerLead" ADD COLUMN "note" TEXT;
ALTER TABLE "PartnerLead" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

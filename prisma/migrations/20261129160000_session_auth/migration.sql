-- Server-minted sessions: secret token (hashed) + connection state machine.
-- Presence rows are transient (seconds), so clearing them is safe.
DELETE FROM "Signal";
DELETE FROM "Presence";

-- AlterTable
ALTER TABLE "Presence" ADD COLUMN "tokenHash" TEXT NOT NULL,
ADD COLUMN "partnerId" TEXT,
ADD COLUMN "pendingTo" TEXT,
ADD COLUMN "lastRequestAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Presence_tokenHash_key" ON "Presence"("tokenHash");

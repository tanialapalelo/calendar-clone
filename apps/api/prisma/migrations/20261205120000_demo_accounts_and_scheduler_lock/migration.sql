-- Per-visit demo accounts: flagged so they can be wiped and never emailed.
ALTER TABLE "User" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "User_isDemo_createdAt_idx" ON "User"("isDemo", "createdAt");

-- Lease lock for background jobs (reminder tick, demo wipe).
CREATE TABLE "SchedulerLock" (
    "name" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "lockedUntil" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchedulerLock_pkey" PRIMARY KEY ("name")
);

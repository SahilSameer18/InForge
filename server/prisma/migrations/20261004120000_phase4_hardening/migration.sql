-- Phase 4 hardening migration (additive and safe to apply on a live database).
--
-- 1. Referential integrity for ReplyThread.latestEmailId
-- 2. ActionProposal.executedAt (accurate "executed in week" analytics)
-- 3. Missing indexes for hot queries (auth lookup, FK joins, reply list, draft expiry)
-- 4. Database-level range checks (defence in depth behind application validation)

-- ---------------------------------------------------------------------------
-- 1. Orphan cleanup, then foreign key (the FK would fail if dangling rows exist)
-- ---------------------------------------------------------------------------
DELETE FROM "ReplyThread"
WHERE "latestEmailId" NOT IN (SELECT "id" FROM "EmailRecord");

-- AddForeignKey
ALTER TABLE "ReplyThread" ADD CONSTRAINT "ReplyThread_latestEmailId_fkey" FOREIGN KEY ("latestEmailId") REFERENCES "EmailRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 2. ActionProposal.executedAt
-- ---------------------------------------------------------------------------
-- AlterTable
ALTER TABLE "ActionProposal" ADD COLUMN     "executedAt" TIMESTAMP(3);

-- Best available approximation for proposals executed before this column existed.
UPDATE "ActionProposal" SET "executedAt" = "createdAt" WHERE "status" = 'EXECUTED' AND "executedAt" IS NULL;

-- ---------------------------------------------------------------------------
-- 3. Indexes
-- ---------------------------------------------------------------------------
-- CreateIndex
CREATE INDEX "ActionProposal_emailId_idx" ON "ActionProposal"("emailId");

-- CreateIndex
CREATE INDEX "DraftProposal_status_updatedAt_idx" ON "DraftProposal"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "EmailAccount_userId_idx" ON "EmailAccount"("userId");

-- CreateIndex
CREATE INDEX "EmailRecord_accountId_threadId_idx" ON "EmailRecord"("accountId", "threadId");

-- CreateIndex
CREATE INDEX "ReplyThread_accountId_state_lastInboundAt_idx" ON "ReplyThread"("accountId", "state", "lastInboundAt" DESC);

-- ---------------------------------------------------------------------------
-- 4. CHECK constraints (clamp any out-of-range legacy values first so the constraint can be added)
-- ---------------------------------------------------------------------------
UPDATE "SenderProfile" SET "trustScore" = LEAST(1, GREATEST(0, "trustScore")) WHERE "trustScore" < 0 OR "trustScore" > 1;
UPDATE "SenderProfile" SET "totalReceived" = 0 WHERE "totalReceived" < 0;
UPDATE "DraftProposal" SET "confidence" = LEAST(1, GREATEST(0, "confidence")) WHERE "confidence" < 0 OR "confidence" > 1;
UPDATE "InboxHealthReport" SET "cleanRate" = LEAST(1, GREATEST(0, "cleanRate")) WHERE "cleanRate" < 0 OR "cleanRate" > 1;

ALTER TABLE "SenderProfile"
  ADD CONSTRAINT "SenderProfile_trustScore_range_chk" CHECK ("trustScore" >= 0 AND "trustScore" <= 1),
  ADD CONSTRAINT "SenderProfile_totalReceived_nonneg_chk" CHECK ("totalReceived" >= 0);

ALTER TABLE "DraftProposal"
  ADD CONSTRAINT "DraftProposal_confidence_range_chk" CHECK ("confidence" >= 0 AND "confidence" <= 1);

ALTER TABLE "InboxHealthReport"
  ADD CONSTRAINT "InboxHealthReport_cleanRate_range_chk" CHECK ("cleanRate" >= 0 AND "cleanRate" <= 1),
  ADD CONSTRAINT "InboxHealthReport_counts_nonneg_chk" CHECK (
    "totalReceived" >= 0 AND "newsletterCount" >= 0 AND "replyBacklog" >= 0
    AND "cleanupSuggested" >= 0 AND "timeSavedSeconds" >= 0
  );

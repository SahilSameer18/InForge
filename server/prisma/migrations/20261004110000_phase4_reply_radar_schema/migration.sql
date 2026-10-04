-- CreateEnum
CREATE TYPE "ReplyUrgency" AS ENUM ('CRITICAL', 'TODAY', 'THIS_WEEK', 'FLEXIBLE');

-- CreateEnum
CREATE TYPE "ReplyState" AS ENUM ('NEEDS_REPLY', 'ANSWERED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "DraftStatus" AS ENUM ('GENERATING', 'GENERATED', 'FAILED', 'SAVED_TO_GMAIL', 'DISMISSED');

-- CreateEnum
CREATE TYPE "DraftTone" AS ENUM ('PROFESSIONAL', 'CASUAL', 'FORMAL', 'DIRECT');

-- AlterTable
ALTER TABLE "InboxHealthReport" ADD COLUMN     "cleanRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "replyVelocityHours" DOUBLE PRECISION,
ADD COLUMN     "timeSavedSeconds" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SenderProfile" ADD COLUMN     "lastNewsletterSignalAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ReplyThread" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "latestEmailId" TEXT NOT NULL,
    "urgency" "ReplyUrgency" NOT NULL DEFAULT 'FLEXIBLE',
    "state" "ReplyState" NOT NULL DEFAULT 'NEEDS_REPLY',
    "lastInboundAt" TIMESTAMP(3) NOT NULL,
    "answeredAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),

    CONSTRAINT "ReplyThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DraftProposal" (
    "id" TEXT NOT NULL,
    "replyThreadId" TEXT NOT NULL,
    "tone" "DraftTone" NOT NULL DEFAULT 'PROFESSIONAL',
    "subject" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "keyPoints" TEXT[],
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" "DraftStatus" NOT NULL DEFAULT 'GENERATING',
    "failureCode" TEXT,
    "gmailDraftId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DraftProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReplyThread_accountId_threadId_key" ON "ReplyThread"("accountId", "threadId");

-- CreateIndex
CREATE UNIQUE INDEX "DraftProposal_replyThreadId_key" ON "DraftProposal"("replyThreadId");

-- AddForeignKey
ALTER TABLE "ReplyThread" ADD CONSTRAINT "ReplyThread_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "EmailAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DraftProposal" ADD CONSTRAINT "DraftProposal_replyThreadId_fkey" FOREIGN KEY ("replyThreadId") REFERENCES "ReplyThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

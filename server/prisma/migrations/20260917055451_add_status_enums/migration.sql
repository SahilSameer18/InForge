/*
  Warnings:

  - The `decision` column on the `ActionProposal` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `status` column on the `ActionProposal` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `status` column on the `EmailAccount` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `category` column on the `EmailRecord` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `userOverride` column on the `SenderProfile` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `lastStatus` column on the `SyncState` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `status` column on the `UnsubscribeRequest` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - Changed the type of `proposedAction` on the `ActionProposal` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `riskLevel` on the `ActionProposal` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `category` on the `EmailClassification` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `priority` on the `EmailClassification` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `riskLevel` on the `EmailClassification` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `mechanism` on the `UnsubscribeRequest` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.

*/
-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('CONNECTED', 'DISCONNECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "EmailCategory" AS ENUM ('NEWSLETTER', 'RECEIPT', 'PROTECTED', 'PERSONAL', 'UNCATEGORIZED');

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('IDLE', 'SYNCING', 'ERROR');

-- CreateEnum
CREATE TYPE "PriorityLevel" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "RiskLevel" AS ENUM ('SAFE', 'LOW', 'MEDIUM', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ProposedActionType" AS ENUM ('ARCHIVE', 'LABEL', 'MARK_READ', 'TRASH');

-- CreateEnum
CREATE TYPE "ProposalDecision" AS ENUM ('ALLOW_AUTO', 'REQUIRE_APPROVAL', 'DENY');

-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED', 'EXECUTED');

-- CreateEnum
CREATE TYPE "UnsubscribeMechanism" AS ENUM ('HEADER_LINK', 'MAILTO', 'FORM');

-- CreateEnum
CREATE TYPE "UnsubscribeStatus" AS ENUM ('PENDING', 'CONFIRMED', 'EXECUTED', 'FAILED');

-- CreateEnum
CREATE TYPE "SenderOverride" AS ENUM ('ALWAYS_TRUST', 'ALWAYS_PROTECT');

-- AlterTable
ALTER TABLE "ActionProposal" DROP COLUMN "proposedAction",
ADD COLUMN     "proposedAction" "ProposedActionType" NOT NULL,
DROP COLUMN "riskLevel",
ADD COLUMN     "riskLevel" "RiskLevel" NOT NULL,
DROP COLUMN "decision",
ADD COLUMN     "decision" "ProposalDecision" NOT NULL DEFAULT 'REQUIRE_APPROVAL',
DROP COLUMN "status",
ADD COLUMN     "status" "ProposalStatus" NOT NULL DEFAULT 'PROPOSED';

-- AlterTable
ALTER TABLE "EmailAccount" DROP COLUMN "status",
ADD COLUMN     "status" "AccountStatus" NOT NULL DEFAULT 'CONNECTED';

-- AlterTable
ALTER TABLE "EmailClassification" DROP COLUMN "category",
ADD COLUMN     "category" "EmailCategory" NOT NULL,
DROP COLUMN "priority",
ADD COLUMN     "priority" "PriorityLevel" NOT NULL,
DROP COLUMN "riskLevel",
ADD COLUMN     "riskLevel" "RiskLevel" NOT NULL;

-- AlterTable
ALTER TABLE "EmailRecord" DROP COLUMN "category",
ADD COLUMN     "category" "EmailCategory" NOT NULL DEFAULT 'UNCATEGORIZED';

-- AlterTable
ALTER TABLE "SenderProfile" DROP COLUMN "userOverride",
ADD COLUMN     "userOverride" "SenderOverride";

-- AlterTable
ALTER TABLE "SyncState" DROP COLUMN "lastStatus",
ADD COLUMN     "lastStatus" "SyncStatus" NOT NULL DEFAULT 'IDLE';

-- AlterTable
ALTER TABLE "UnsubscribeRequest" DROP COLUMN "mechanism",
ADD COLUMN     "mechanism" "UnsubscribeMechanism" NOT NULL,
DROP COLUMN "status",
ADD COLUMN     "status" "UnsubscribeStatus" NOT NULL DEFAULT 'PENDING';

-- CreateIndex
CREATE INDEX "ActionProposal_status_createdAt_idx" ON "ActionProposal"("status", "createdAt");

-- CreateIndex
CREATE INDEX "EmailRecord_accountId_category_idx" ON "EmailRecord"("accountId", "category");

-- CreateIndex
CREATE INDEX "UnsubscribeRequest_emailId_idx" ON "UnsubscribeRequest"("emailId");

-- AddForeignKey
ALTER TABLE "UnsubscribeRequest" ADD CONSTRAINT "UnsubscribeRequest_emailId_fkey" FOREIGN KEY ("emailId") REFERENCES "EmailRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

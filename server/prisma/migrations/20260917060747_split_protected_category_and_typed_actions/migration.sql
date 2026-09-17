/*
  Warnings:

  - The `allowedActions` column on the `SafetyPolicy` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - Changed the type of `actionType` on the `AuditLog` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `category` on the `SafetyPolicy` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.

*/
-- CreateEnum
CREATE TYPE "ProtectedCategory" AS ENUM ('FINANCIAL', 'SECURITY_ALERT', 'LEGAL', 'EMPLOYMENT', 'GOVERNMENT');

-- CreateEnum
CREATE TYPE "AuditActionType" AS ENUM ('ARCHIVE', 'LABEL', 'MARK_READ', 'TRASH', 'RESTORE', 'UNSUBSCRIBE');

-- AlterTable
ALTER TABLE "AuditLog" DROP COLUMN "actionType",
ADD COLUMN     "actionType" "AuditActionType" NOT NULL;

-- AlterTable
ALTER TABLE "EmailClassification" ADD COLUMN     "protectedCategory" "ProtectedCategory";

-- AlterTable
ALTER TABLE "SafetyPolicy" DROP COLUMN "category",
ADD COLUMN     "category" "ProtectedCategory" NOT NULL,
DROP COLUMN "allowedActions",
ADD COLUMN     "allowedActions" "ProposedActionType"[];

-- CreateIndex
CREATE UNIQUE INDEX "SafetyPolicy_userId_category_key" ON "SafetyPolicy"("userId", "category");

-- CreateEnum
CREATE TYPE "AuditCategory" AS ENUM ('mutation', 'security', 'system');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('success', 'denied', 'failure');

-- CreateEnum
CREATE TYPE "AuditSeverity" AS ENUM ('info', 'warning', 'error', 'critical');

-- CreateEnum
CREATE TYPE "FeatureFlagTargetType" AS ENUM ('user', 'role');

-- AlterTable
ALTER TABLE "AuditEntry" ADD COLUMN     "category" "AuditCategory" NOT NULL DEFAULT 'mutation',
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "outcome" "AuditOutcome" NOT NULL DEFAULT 'success',
ADD COLUMN     "severity" "AuditSeverity" NOT NULL DEFAULT 'info',
ADD COLUMN     "userAgent" TEXT;

-- CreateTable
CREATE TABLE "FeatureFlag" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "defaultValue" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMPTZ(3),
    "endsAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedById" UUID,

    CONSTRAINT "FeatureFlag_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "FeatureFlagTarget" (
    "id" UUID NOT NULL,
    "flagKey" TEXT NOT NULL,
    "targetType" "FeatureFlagTargetType" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "value" BOOLEAN NOT NULL,

    CONSTRAINT "FeatureFlagTarget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FeatureFlagTarget_flagKey_targetType_subjectId_key" ON "FeatureFlagTarget"("flagKey", "targetType", "subjectId");

-- CreateIndex
CREATE INDEX "AuditEntry_category_at_idx" ON "AuditEntry"("category", "at");

-- AddForeignKey
ALTER TABLE "FeatureFlag" ADD CONSTRAINT "FeatureFlag_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureFlagTarget" ADD CONSTRAINT "FeatureFlagTarget_flagKey_fkey" FOREIGN KEY ("flagKey") REFERENCES "FeatureFlag"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- A flag's window, when both ends are set, must not be empty.
ALTER TABLE "FeatureFlag" ADD CONSTRAINT "FeatureFlag_window_check"
  CHECK ("startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" > "startsAt");

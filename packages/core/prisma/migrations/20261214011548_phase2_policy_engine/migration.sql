-- CreateEnum
CREATE TYPE "PolicyStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PolicyVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- AlterTable
ALTER TABLE "evaluations" ADD COLUMN     "action_name" TEXT,
ADD COLUMN     "agent_id" TEXT,
ADD COLUMN     "context_hash" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "policy_id" TEXT,
ADD COLUMN     "policy_version_id" TEXT,
ADD COLUMN     "policy_version_number" INTEGER,
ADD COLUMN     "risk_level" "RiskLevel",
ADD COLUMN     "risk_score" INTEGER,
ADD COLUMN     "tool_slug" TEXT NOT NULL DEFAULT 'unknown',
ADD COLUMN     "trace_json" JSONB,
ALTER COLUMN "action_request_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "policies" ADD COLUMN     "created_by_id" TEXT,
ADD COLUMN     "current_active_version_id" TEXT,
ADD COLUMN     "status" "PolicyStatus" NOT NULL DEFAULT 'DRAFT';

-- AlterTable
ALTER TABLE "policy_versions" ADD COLUMN     "created_by_id" TEXT,
ADD COLUMN     "status" "PolicyVersionStatus" NOT NULL DEFAULT 'DRAFT';

-- CreateIndex
CREATE INDEX "evaluations_organization_id_created_at_idx" ON "evaluations"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "policies_organization_id_status_idx" ON "policies"("organization_id", "status");

-- CreateIndex
CREATE INDEX "policy_versions_organization_id_policy_id_status_idx" ON "policy_versions"("organization_id", "policy_id", "status");

-- AddForeignKey
ALTER TABLE "policies" ADD CONSTRAINT "policies_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_versions" ADD CONSTRAINT "policy_versions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterEnum
ALTER TYPE "ApprovalStatus" ADD VALUE 'CANCELLED';

-- DropIndex
DROP INDEX "approval_requests_organization_id_action_request_id_idx";

-- AlterTable
ALTER TABLE "approval_requests" ADD COLUMN     "action_name" TEXT NOT NULL DEFAULT 'execute',
ADD COLUMN     "action_summary" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "decision_evidence_hash" TEXT,
ADD COLUMN     "policy_id" TEXT,
ADD COLUMN     "policy_version_id" TEXT,
ADD COLUMN     "requested_by_id" TEXT,
ADD COLUMN     "risk_assessment_id" TEXT,
ADD COLUMN     "risk_level" "RiskLevel",
ADD COLUMN     "risk_score" INTEGER,
ADD COLUMN     "tool_slug" TEXT NOT NULL DEFAULT 'unknown';

-- AlterTable
ALTER TABLE "audit_checkpoints" ADD COLUMN     "from_sequence" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "signature_algorithm" TEXT NOT NULL DEFAULT 'Ed25519',
ADD COLUMN     "signing_key_id" TEXT NOT NULL DEFAULT 'ed25519-local-v1';

-- CreateTable
CREATE TABLE "audit_signing_keys" (
    "id" TEXT NOT NULL,
    "key_id" TEXT NOT NULL,
    "algorithm" TEXT NOT NULL DEFAULT 'Ed25519',
    "public_key_pem" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "rotated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_signing_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "audit_signing_keys_key_id_key" ON "audit_signing_keys"("key_id");

-- CreateIndex
CREATE INDEX "audit_signing_keys_is_active_idx" ON "audit_signing_keys"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_action_request_id_key" ON "approval_requests"("action_request_id");

-- CreateIndex
CREATE INDEX "approval_requests_organization_id_agent_id_idx" ON "approval_requests"("organization_id", "agent_id");

-- CreateIndex
CREATE INDEX "approval_requests_organization_id_tool_slug_idx" ON "approval_requests"("organization_id", "tool_slug");

-- CreateIndex
CREATE INDEX "audit_checkpoints_signing_key_id_idx" ON "audit_checkpoints"("signing_key_id");


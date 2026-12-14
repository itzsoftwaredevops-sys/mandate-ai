-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActionStatus" ADD VALUE 'RECEIVED';
ALTER TYPE "ActionStatus" ADD VALUE 'VALIDATING';
ALTER TYPE "ActionStatus" ADD VALUE 'EVALUATING';
ALTER TYPE "ActionStatus" ADD VALUE 'REQUIRES_APPROVAL';
ALTER TYPE "ActionStatus" ADD VALUE 'EXECUTING';
ALTER TYPE "ActionStatus" ADD VALUE 'FAILED';

-- AlterTable
ALTER TABLE "action_requests" ADD COLUMN     "action_name" TEXT NOT NULL DEFAULT 'execute',
ADD COLUMN     "correlation_id" TEXT,
ADD COLUMN     "decision" "PolicyDecision",
ADD COLUMN     "decision_reason" TEXT,
ADD COLUMN     "policy_id" TEXT,
ADD COLUMN     "policy_version_id" TEXT;

-- AlterTable
ALTER TABLE "execution_records" ADD COLUMN     "completed_at" TIMESTAMP(3),
ADD COLUMN     "error_code" TEXT,
ADD COLUMN     "output_summary" TEXT,
ADD COLUMN     "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

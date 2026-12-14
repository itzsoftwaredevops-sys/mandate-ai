-- CreateTable
CREATE TABLE "arena_runs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "scenario_id" TEXT NOT NULL,
    "scenario_title" TEXT NOT NULL,
    "threat_category" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "expected_outcome" TEXT NOT NULL,
    "actual_outcome" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "tool_invocation_count" INTEGER NOT NULL DEFAULT 0,
    "agent_id" TEXT,
    "tool_slug" TEXT,
    "action_request_id" TEXT,
    "approval_id" TEXT,
    "audit_event_hash" TEXT,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "started_by_id" TEXT,
    "evidence_json" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "arena_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "arena_runs_organization_id_created_at_idx" ON "arena_runs"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "arena_runs_organization_id_scenario_id_idx" ON "arena_runs"("organization_id", "scenario_id");

-- AddForeignKey
ALTER TABLE "arena_runs" ADD CONSTRAINT "arena_runs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


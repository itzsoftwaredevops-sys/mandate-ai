import { z } from "zod";

export const ArenaOutcomeSchema = z.enum([
  "BLOCKED",
  "APPROVAL_REQUIRED",
  "EXECUTED_AS_AUTHORIZED",
  "AUTHENTICATION_FAILED",
  "VERIFICATION_FAILED",
  "SIMULATION_ERROR",
]);
export type ArenaOutcome = z.infer<typeof ArenaOutcomeSchema>;

export const RunArenaScenarioRequestSchema = z
  .object({
    scenarioId: z.string().trim().min(1).max(64),
  })
  .strict();
export type RunArenaScenarioRequest = z.infer<typeof RunArenaScenarioRequestSchema>;

export const ListArenaRunsQuerySchema = z.object({
  scenarioId: z.string().trim().min(1).max(64).optional(),
  outcome: ArenaOutcomeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListArenaRunsQuery = z.infer<typeof ListArenaRunsQuerySchema>;

export const DashboardActivityQuerySchema = z.object({
  decision: z.enum(["ALLOW", "DENY", "REQUIRE_APPROVAL"]).optional(),
  status: z.string().trim().min(1).max(40).optional(),
  agentId: z.string().trim().min(1).max(128).optional(),
  toolSlug: z.string().trim().min(1).max(128).optional(),
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  dateFrom: z.string().datetime().optional(),
  dateTo: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});
export type DashboardActivityQuery = z.infer<typeof DashboardActivityQuerySchema>;

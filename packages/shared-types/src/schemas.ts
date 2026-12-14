import { z } from "zod";

export const RoleSchema = z.enum(["OWNER", "ADMIN", "APPROVER", "ANALYST", "VIEWER"]);
export type Role = z.infer<typeof RoleSchema>;

export const AgentStatusSchema = z.enum(["ACTIVE", "SUSPENDED", "REVOKED"]);
export type AgentStatus = z.infer<typeof AgentStatusSchema>;

export const PolicyDecisionSchema = z.enum(["ALLOW", "DENY", "REQUIRE_APPROVAL"]);
export type PolicyDecision = z.infer<typeof PolicyDecisionSchema>;

export const ActionStatusSchema = z.enum([
  "PENDING_EVALUATION",
  "DENIED",
  "AWAITING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "EXPIRED",
  "EXECUTED",
  "EXECUTION_FAILED",
]);
export type ActionStatus = z.infer<typeof ActionStatusSchema>;

export const RiskLevelSchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const ToolCategorySchema = z.enum([
  "FINANCE",
  "DATABASE",
  "CRM",
  "COMMUNICATION",
  "INTERNAL_API",
  "DATA_EXPORT",
]);
export type ToolCategory = z.infer<typeof ToolCategorySchema>;

export const ExecuteActionRequestSchema = z.object({
  toolSlug: z.string().min(1).max(128).regex(/^[a-z0-9._-]+$/i),
  parameters: z.record(z.string(), z.unknown()).default({}),
  idempotencyKey: z.string().min(8).max(128),
  approvalId: z.string().min(1).max(128).optional(),
  context: z
    .object({
      sessionId: z.string().max(128).optional(),
      traceId: z.string().max(128).optional(),
      reason: z.string().max(500).optional(),
    })
    .optional(),
});
export type ExecuteActionRequest = z.infer<typeof ExecuteActionRequestSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

import { z } from "zod";

export const ApprovalLifecycleStatusSchema = z.enum([
  "PENDING",
  "APPROVED",
  "REJECTED",
  "EXPIRED",
  "CANCELLED",
  "CONSUMED",
]);
export type ApprovalLifecycleStatus = z.infer<typeof ApprovalLifecycleStatusSchema>;

export const ApproveActionRequestSchema = z
  .object({
    note: z.string().trim().min(1).max(500).optional(),
  })
  .strict();
export type ApproveActionRequest = z.infer<typeof ApproveActionRequestSchema>;

export const RejectActionRequestSchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();
export type RejectActionRequest = z.infer<typeof RejectActionRequestSchema>;

export const CancelApprovalRequestSchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();
export type CancelApprovalRequest = z.infer<typeof CancelApprovalRequestSchema>;

export const ListApprovalsQuerySchema = z.object({
  status: ApprovalLifecycleStatusSchema.optional(),
  agentId: z.string().min(1).max(128).optional(),
  toolSlug: z.string().min(1).max(128).optional(),
  requestedById: z.string().min(1).max(128).optional(),
  createdAfter: z.string().datetime().optional(),
  createdBefore: z.string().datetime().optional(),
  expiresBefore: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListApprovalsQuery = z.infer<typeof ListApprovalsQuerySchema>;

export const VerifyAuditRequestSchema = z
  .object({
    checkpointId: z.string().min(1).max(128).optional(),
  })
  .strict();
export type VerifyAuditRequest = z.infer<typeof VerifyAuditRequestSchema>;

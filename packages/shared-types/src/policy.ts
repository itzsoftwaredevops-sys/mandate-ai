import { z } from "zod";

const PolicySlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Policy slug must be lowercase alphanumeric with hyphens");

export const PolicyStatusSchema = z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]);
export type PolicyStatus = z.infer<typeof PolicyStatusSchema>;

export const PolicyVersionStatusSchema = z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]);
export type PolicyVersionStatus = z.infer<typeof PolicyVersionStatusSchema>;

export const CreatePolicyRequestSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: PolicySlugSchema,
  description: z.string().trim().max(500).optional(),
  document: z.unknown(),
});
export type CreatePolicyRequest = z.infer<typeof CreatePolicyRequestSchema>;

export const CreatePolicyVersionRequestSchema = z.object({
  document: z.unknown(),
});
export type CreatePolicyVersionRequest = z.infer<typeof CreatePolicyVersionRequestSchema>;

export const ValidatePolicyRequestSchema = z.object({
  document: z.unknown(),
});
export type ValidatePolicyRequest = z.infer<typeof ValidatePolicyRequestSchema>;

export const PublishPolicyRequestSchema = z.object({
  versionId: z.string().min(1).max(128).optional(),
  versionNumber: z.number().int().positive().optional(),
});
export type PublishPolicyRequest = z.infer<typeof PublishPolicyRequestSchema>;

export const ActivatePolicyRequestSchema = z.object({
  versionId: z.string().min(1).max(128).optional(),
  versionNumber: z.number().int().positive().optional(),
});
export type ActivatePolicyRequest = z.infer<typeof ActivatePolicyRequestSchema>;

export const EvaluatePolicyRequestSchema = z.object({
  agentId: z.string().min(1).max(128),
  toolSlug: z.string().min(1).max(128).regex(/^[a-z0-9._-]+$/i),
  action: z.string().min(1).max(128).optional(),
  resource: z.string().min(1).max(256).optional(),
  parameters: z.record(z.string(), z.unknown()).default({}),
  context: z.record(z.string(), z.unknown()).optional(),
  policyId: z.string().min(1).max(128).optional(),
});
export type EvaluatePolicyRequest = z.infer<typeof EvaluatePolicyRequestSchema>;

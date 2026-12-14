import { z } from "zod";
import { AgentStatusSchema, RoleSchema } from "./schemas";

const SlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase alphanumeric with hyphens");

export const RegisterRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(10).max(128),
  organizationName: z.string().trim().min(2).max(120).optional(),
  organizationSlug: SlugSchema.optional(),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(1).max(128),
  organizationId: z.string().min(1).max(128).optional(),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const CreateOrganizationRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: SlugSchema,
});
export type CreateOrganizationRequest = z.infer<typeof CreateOrganizationRequestSchema>;

export const AddMemberRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  role: RoleSchema,
});
export type AddMemberRequest = z.infer<typeof AddMemberRequestSchema>;

export const UpdateMemberRoleRequestSchema = z.object({
  role: RoleSchema,
});
export type UpdateMemberRoleRequest = z.infer<typeof UpdateMemberRoleRequestSchema>;

export const CreateAgentRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: SlugSchema,
  description: z.string().trim().max(500).optional(),
  roles: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  allowedToolSlugs: z
    .array(z.string().trim().min(1).max(128).regex(/^[a-z0-9._-]+$/i))
    .max(50)
    .default([]),
  rateLimitPerMinute: z.number().int().min(1).max(10000).default(30),
  dailyQuota: z.number().int().min(1).max(1000000).default(1000),
});
export type CreateAgentRequest = z.infer<typeof CreateAgentRequestSchema>;

export const UpdateAgentRequestSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  status: AgentStatusSchema.optional(),
  roles: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  allowedToolSlugs: z
    .array(z.string().trim().min(1).max(128).regex(/^[a-z0-9._-]+$/i))
    .max(50)
    .optional(),
  rateLimitPerMinute: z.number().int().min(1).max(10000).optional(),
  dailyQuota: z.number().int().min(1).max(1000000).optional(),
});
export type UpdateAgentRequest = z.infer<typeof UpdateAgentRequestSchema>;

export const IssueAgentCredentialRequestSchema = z.object({
  label: z.string().trim().min(2).max(100),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});
export type IssueAgentCredentialRequest = z.infer<typeof IssueAgentCredentialRequestSchema>;

export const RotateAgentCredentialRequestSchema = z.object({
  label: z.string().trim().min(2).max(100).optional(),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});
export type RotateAgentCredentialRequest = z.infer<typeof RotateAgentCredentialRequestSchema>;

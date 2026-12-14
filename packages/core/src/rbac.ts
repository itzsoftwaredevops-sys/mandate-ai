import type { Role } from "@mandate/shared-types";
import { ForbiddenError } from "./errors";

export type Permission =
  | "org:read"
  | "org:update"
  | "org:manage_members"
  | "org:manage_owners"
  | "agent:read"
  | "agent:write"
  | "agent:manage_credentials"
  | "policy:read"
  | "policy:write"
  | "policy:publish"
  | "approval:read"
  | "approval:decide"
  | "audit:read"
  | "audit:verify";

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  OWNER: new Set<Permission>([
    "org:read",
    "org:update",
    "org:manage_members",
    "org:manage_owners",
    "agent:read",
    "agent:write",
    "agent:manage_credentials",
    "policy:read",
    "policy:write",
    "policy:publish",
    "approval:read",
    "approval:decide",
    "audit:read",
    "audit:verify",
  ]),
  ADMIN: new Set<Permission>([
    "org:read",
    "org:update",
    "org:manage_members",
    "agent:read",
    "agent:write",
    "agent:manage_credentials",
    "policy:read",
    "policy:write",
    "policy:publish",
    "approval:read",
    "approval:decide",
    "audit:read",
    "audit:verify",
  ]),
  APPROVER: new Set<Permission>([
    "org:read",
    "agent:read",
    "policy:read",
    "approval:read",
    "approval:decide",
    "audit:read",
  ]),
  ANALYST: new Set<Permission>([
    "org:read",
    "agent:read",
    "policy:read",
    "approval:read",
    "audit:read",
    "audit:verify",
  ]),
  VIEWER: new Set<Permission>([
    "org:read",
    "agent:read",
    "policy:read",
    "approval:read",
    "audit:read",
  ]),
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

export function assertPermission(role: Role, permission: Permission): void {
  if (!hasPermission(role, permission)) {
    throw new ForbiddenError(`Role ${role} does not have permission '${permission}'`);
  }
}

/**
 * Enforces anti-escalation rules for membership role assignment and updates:
 * - Actor must hold `org:manage_members`.
 * - Only `OWNER` may grant `OWNER` or modify an existing `OWNER`.
 */
export function assertCanManageRole(
  actorRole: Role,
  targetCurrentRole: Role | null,
  targetNewRole: Role
): void {
  assertPermission(actorRole, "org:manage_members");

  const touchesOwner = targetCurrentRole === "OWNER" || targetNewRole === "OWNER";
  if (touchesOwner && !hasPermission(actorRole, "org:manage_owners")) {
    throw new ForbiddenError(
      "Role escalation denied: only organization OWNER may assign or modify OWNER roles",
      "ROLE_ESCALATION_DENIED"
    );
  }
}

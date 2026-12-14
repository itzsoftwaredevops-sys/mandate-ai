import { describe, expect, it } from "vitest";
import { assertCanManageRole, assertPermission, hasPermission } from "./rbac";

describe("server-side RBAC and role escalation prevention", () => {
  it("enforces least-privilege permissions per role", () => {
    expect(hasPermission("OWNER", "org:manage_owners")).toBe(true);
    expect(hasPermission("ADMIN", "org:manage_members")).toBe(true);
    expect(hasPermission("ADMIN", "org:manage_owners")).toBe(false);
    expect(hasPermission("APPROVER", "approval:decide")).toBe(true);
    expect(hasPermission("APPROVER", "agent:write")).toBe(false);
    expect(hasPermission("ANALYST", "audit:verify")).toBe(true);
    expect(hasPermission("ANALYST", "approval:decide")).toBe(false);
    expect(hasPermission("VIEWER", "agent:read")).toBe(true);
    expect(hasPermission("VIEWER", "agent:manage_credentials")).toBe(false);
  });

  it("blocks ADMIN from escalating anyone to OWNER or modifying an OWNER", () => {
    expect(() => assertCanManageRole("ADMIN", null, "ANALYST")).not.toThrow();
    expect(() => assertCanManageRole("ADMIN", "VIEWER", "ADMIN")).not.toThrow();

    expect(() => assertCanManageRole("ADMIN", null, "OWNER")).toThrow(/Role escalation denied/);
    expect(() => assertCanManageRole("ADMIN", "ADMIN", "OWNER")).toThrow(/Role escalation denied/);
    expect(() => assertCanManageRole("ADMIN", "OWNER", "ADMIN")).toThrow(/Role escalation denied/);
  });

  it("blocks non-admin roles from managing members or agents", () => {
    expect(() => assertCanManageRole("APPROVER", null, "VIEWER")).toThrow(/does not have permission/);
    expect(() => assertCanManageRole("VIEWER", "VIEWER", "ADMIN")).toThrow(/does not have permission/);
    expect(() => assertPermission("VIEWER", "agent:write")).toThrow(/does not have permission/);
  });
});

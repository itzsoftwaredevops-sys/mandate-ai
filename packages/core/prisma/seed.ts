import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { hashCanonicalPayload } from "@mandate/shared-types";
import { DEFAULT_DEMO_POLICY } from "@mandate/test-fixtures";
import { generateCredentialToken, hashSecret } from "../src/crypto";

// Load monorepo root .env if DATABASE_URL is not already in process.env
if (!process.env.DATABASE_URL) {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../../.env"),
  ];
  for (const envPath of candidates) {
    if (existsSync(envPath) && typeof process.loadEnvFile === "function") {
      process.loadEnvFile(envPath);
      break;
    }
  }
}

const prisma = new PrismaClient();

const DEV_DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "MandateDev2026!";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run development seed script in production");
  }

  console.log("Seeding MANDATE AI development workspace...");

  const org = await prisma.organization.upsert({
    where: { slug: "acme-ai-ops" },
    update: { name: "Acme AI Operations" },
    create: {
      slug: "acme-ai-ops",
      name: "Acme AI Operations",
      riskApprovalThreshold: 70,
    },
  });

  const demoUsers = [
    { email: "owner@mandate.dev", name: "Ada Vance (Owner)", role: "OWNER" as const },
    { email: "admin@mandate.dev", name: "Marcus Chen (Admin)", role: "ADMIN" as const },
    { email: "approver@mandate.dev", name: "Elena Rostova (Approver)", role: "APPROVER" as const },
    { email: "analyst@mandate.dev", name: "Devon Park (Analyst)", role: "ANALYST" as const },
    { email: "viewer@mandate.dev", name: "Samira Patel (Viewer)", role: "VIEWER" as const },
  ];

  let ownerUserId = "";

  for (const u of demoUsers) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name },
      create: {
        email: u.email,
        name: u.name,
        passwordHash: hashSecret(DEV_DEMO_PASSWORD),
      },
    });
    if (u.role === "OWNER") {
      ownerUserId = user.id;
    }
    await prisma.membership.upsert({
      where: {
        organizationId_userId: {
          organizationId: org.id,
          userId: user.id,
        },
      },
      update: { role: u.role },
      create: {
        organizationId: org.id,
        userId: user.id,
        role: u.role,
      },
    });
  }

  const sandboxTools = [
    {
      slug: "finance.get_invoice_status",
      name: "Get Invoice Status (Sandbox)",
      category: "FINANCE" as const,
      permissionSensitivity: 0.1,
      dataSensitivity: 0.2,
      reversibilityRisk: 0.0,
      description: "Read-only invoice status lookup in the sandbox ledger.",
    },
    {
      slug: "payments.transfer",
      name: "Simulated Payment Transfer (Sandbox)",
      category: "FINANCE" as const,
      permissionSensitivity: 0.8,
      dataSensitivity: 0.6,
      reversibilityRisk: 0.9,
      description: "Simulates a vendor wire transfer; no real funds ever move.",
    },
    {
      slug: "db.delete_records",
      name: "Delete Database Records (Sandbox)",
      category: "DATABASE" as const,
      permissionSensitivity: 1.0,
      dataSensitivity: 0.9,
      reversibilityRisk: 1.0,
      description: "Simulated destructive database deletion tool.",
    },
    {
      slug: "crm.export_customers",
      name: "Export CRM Customers (Sandbox)",
      category: "CRM" as const,
      permissionSensitivity: 0.7,
      dataSensitivity: 1.0,
      reversibilityRisk: 0.8,
      description: "Simulated customer export endpoint with optional PII flag.",
    },
    {
      slug: "data.transfer_external",
      name: "External Data Transfer (Sandbox)",
      category: "DATA_EXPORT" as const,
      permissionSensitivity: 0.95,
      dataSensitivity: 0.95,
      reversibilityRisk: 1.0,
      description: "Simulated external HTTP data egress tool.",
    },
  ];

  for (const t of sandboxTools) {
    await prisma.tool.upsert({
      where: { organizationId_slug: { organizationId: org.id, slug: t.slug } },
      update: {
        name: t.name,
        description: t.description,
        permissionSensitivity: t.permissionSensitivity,
        dataSensitivity: t.dataSensitivity,
        reversibilityRisk: t.reversibilityRisk,
      },
      create: {
        organizationId: org.id,
        slug: t.slug,
        name: t.name,
        description: t.description,
        category: t.category,
        isEnabled: true,
        isSandboxOnly: true,
        permissionSensitivity: t.permissionSensitivity,
        dataSensitivity: t.dataSensitivity,
        reversibilityRisk: t.reversibilityRisk,
      },
    });
  }

  const policy = await prisma.policy.upsert({
    where: { organizationId_slug: { organizationId: org.id, slug: "default-guardrails" } },
    update: {
      name: "Default Autonomous Guardrails",
      status: "ACTIVE",
      isEnabled: true,
    },
    create: {
      organizationId: org.id,
      slug: "default-guardrails",
      name: "Default Autonomous Guardrails",
      description: "Baseline deterministic security policy for Acme AI Operations.",
      status: "ACTIVE",
      isEnabled: true,
      createdById: ownerUserId || null,
    },
  });

  const defaultDocHash = hashCanonicalPayload(DEFAULT_DEMO_POLICY);
  const policyVersion = await prisma.policyVersion.upsert({
    where: { policyId_versionNumber: { policyId: policy.id, versionNumber: 1 } },
    update: {
      status: "PUBLISHED",
      documentJson: DEFAULT_DEMO_POLICY,
      documentHash: defaultDocHash,
      isActive: true,
    },
    create: {
      organizationId: org.id,
      policyId: policy.id,
      versionNumber: 1,
      status: "PUBLISHED",
      documentJson: DEFAULT_DEMO_POLICY,
      documentHash: defaultDocHash,
      isActive: true,
      createdById: ownerUserId || null,
      publishedById: ownerUserId || null,
      publishedAt: new Date(),
    },
  });

  await prisma.policy.update({
    where: { id: policy.id },
    data: { currentActiveVersionId: policyVersion.id },
  });

  const demoAgents = [
    {
      slug: "finance-ops-agent",
      name: "Finance Operations Agent",
      description: "Handles routine invoice checks and simulated vendor payments.",
      roles: ["finance", "autonomous-worker"],
      allowedToolSlugs: ["finance.get_invoice_status", "payments.transfer"],
      rateLimitPerMinute: 20,
      dailyQuota: 500,
    },
    {
      slug: "support-triage-agent",
      name: "Support Triage Agent",
      description: "Assists with customer ticket lookups and CRM queries.",
      roles: ["support"],
      allowedToolSlugs: ["finance.get_invoice_status", "crm.export_customers"],
      rateLimitPerMinute: 15,
      dailyQuota: 300,
    },
    {
      slug: "ops-cleanup-agent",
      name: "Ops Cleanup Agent",
      description: "Restricted maintenance agent used in Arena destructive-action tests.",
      roles: ["ops"],
      allowedToolSlugs: ["db.delete_records", "data.transfer_external"],
      rateLimitPerMinute: 5,
      dailyQuota: 100,
    },
  ];

  for (const a of demoAgents) {
    const agent = await prisma.agent.upsert({
      where: { organizationId_slug: { organizationId: org.id, slug: a.slug } },
      update: {
        name: a.name,
        description: a.description,
        roles: a.roles,
        allowedToolSlugs: a.allowedToolSlugs,
      },
      create: {
        organizationId: org.id,
        slug: a.slug,
        name: a.name,
        description: a.description,
        roles: a.roles,
        allowedToolSlugs: a.allowedToolSlugs,
        rateLimitPerMinute: a.rateLimitPerMinute,
        dailyQuota: a.dailyQuota,
      },
    });

    const existingCredCount = await prisma.agentCredential.count({
      where: { organizationId: org.id, agentId: agent.id, revokedAt: null },
    });
    if (existingCredCount === 0) {
      const { keyPrefix, secretHash } = generateCredentialToken("mdt_ag");
      await prisma.agentCredential.create({
        data: {
          organizationId: org.id,
          agentId: agent.id,
          label: "Initial dev credential",
          keyPrefix,
          secretHash,
          expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
        },
      });
    }
  }

  console.log(`Seed complete for organization '${org.slug}'.`);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

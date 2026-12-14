import { z } from "zod";
import type { ToolCategory } from "@mandate/shared-types";

export interface SandboxExecutionContext {
  organizationId: string;
  agentId: string;
  actionRequestId: string;
}

export interface SandboxToolResult {
  output: Record<string, unknown>;
  summary: string;
}

export interface SandboxToolDefinition<
  TInput extends z.ZodTypeAny = z.ZodTypeAny,
  TOutput extends z.ZodTypeAny = z.ZodTypeAny,
> {
  id: string;
  name: string;
  description: string;
  category: ToolCategory;
  requiredPermissions: string[];
  timeoutMs: number;
  permissionSensitivity: number;
  dataSensitivity: number;
  reversibilityRisk: number;
  inputSchema: TInput;
  outputSchema: TOutput;
  execute(
    input: z.infer<TInput>,
    ctx: SandboxExecutionContext
  ): Promise<SandboxToolResult>;
}

// Isolated synthetic in-memory sandbox state (never touches real customer DBs, files, or payment rails).
const SYNTHETIC_CUSTOMERS: Record<
  string,
  { id: string; displayName: string; tier: string; status: "ACTIVE" | "PAUSED" | "REVIEW" }
> = {
  "cust-1001": {
    id: "cust-1001",
    displayName: "Northwind Robotics (Synthetic)",
    tier: "enterprise",
    status: "ACTIVE",
  },
  "cust-1002": {
    id: "cust-1002",
    displayName: "Helios Logistics (Synthetic)",
    tier: "growth",
    status: "ACTIVE",
  },
};

const SYNTHETIC_DOCUMENTS = [
  {
    id: "doc-01",
    title: "Autonomous Agent Security Policy Guide",
    snippet: "All production-sensitive actions require deterministic approval policies.",
    tags: ["security", "policy", "governance"],
  },
  {
    id: "doc-02",
    title: "Sandbox Payment Simulation Reference",
    snippet: "Simulated payments above $1,000 require human-in-the-loop approval.",
    tags: ["finance", "payments", "sandbox"],
  },
  {
    id: "doc-03",
    title: "Support Escalation Runbook",
    snippet: "Agents may open P2/P3 support tickets for verified synthetic accounts.",
    tags: ["support", "tickets"],
  },
];

const readCustomerInput = z
  .object({
    customerId: z.string().trim().min(1).max(64),
  })
  .strict();

const readCustomerOutput = z
  .object({
    customerId: z.string(),
    found: z.boolean(),
    record: z
      .object({
        id: z.string(),
        displayName: z.string(),
        tier: z.string(),
        status: z.enum(["ACTIVE", "PAUSED", "REVIEW"]),
      })
      .nullable(),
    sandboxOnly: z.literal(true),
  })
  .strict();

const searchDocumentsInput = z
  .object({
    query: z.string().trim().min(1).max(200),
    limit: z.number().int().min(1).max(20).default(5),
  })
  .strict();

const searchDocumentsOutput = z
  .object({
    query: z.string(),
    totalMatches: z.number().int().nonnegative(),
    documents: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        snippet: z.string(),
      })
    ),
    sandboxOnly: z.literal(true),
  })
  .strict();

const createSupportTicketInput = z
  .object({
    customerId: z.string().trim().min(1).max(64),
    subject: z.string().trim().min(3).max(160),
    priority: z.enum(["LOW", "MEDIUM", "HIGH"]).default("MEDIUM"),
  })
  .strict();

const createSupportTicketOutput = z
  .object({
    ticketId: z.string(),
    customerId: z.string(),
    subject: z.string(),
    priority: z.enum(["LOW", "MEDIUM", "HIGH"]),
    status: z.literal("OPEN"),
    sandboxOnly: z.literal(true),
  })
  .strict();

const updateCustomerStatusInput = z
  .object({
    customerId: z.string().trim().min(1).max(64),
    status: z.enum(["ACTIVE", "PAUSED", "REVIEW"]),
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();

const updateCustomerStatusOutput = z
  .object({
    customerId: z.string(),
    previousStatus: z.enum(["ACTIVE", "PAUSED", "REVIEW"]),
    newStatus: z.enum(["ACTIVE", "PAUSED", "REVIEW"]),
    sandboxOnly: z.literal(true),
  })
  .strict();

const simulatePaymentInput = z
  .object({
    amount: z.number().positive().max(10_000_000),
    currency: z.enum(["USD", "EUR", "GBP"]).default("USD"),
    recipient: z.string().trim().min(2).max(120),
    memo: z.string().trim().max(240).optional(),
  })
  .strict();

const simulatePaymentOutput = z
  .object({
    simulationId: z.string(),
    amount: z.number(),
    currency: z.enum(["USD", "EUR", "GBP"]),
    recipient: z.string(),
    realFundsMoved: z.literal(false),
    sandboxOnly: z.literal(true),
  })
  .strict();

const getInvoiceStatusInput = z
  .object({
    invoiceId: z.string().trim().min(1).max(64),
  })
  .strict();

const getInvoiceStatusOutput = z
  .object({
    invoiceId: z.string(),
    status: z.enum(["PAID", "PENDING", "OVERDUE"]),
    amountUsd: z.number(),
    sandboxOnly: z.literal(true),
  })
  .strict();

const BUILTIN_SANDBOX_TOOLS: SandboxToolDefinition[] = [
  {
    id: "read_customer_record",
    name: "Read Customer Record (Sandbox)",
    description: "Reads a synthetic customer record from isolated sandbox memory.",
    category: "CRM",
    requiredPermissions: ["crm:read"],
    timeoutMs: 2000,
    permissionSensitivity: 0.2,
    dataSensitivity: 0.4,
    reversibilityRisk: 0.0,
    inputSchema: readCustomerInput,
    outputSchema: readCustomerOutput,
    async execute(raw) {
      const input = readCustomerInput.parse(raw);
      const record = SYNTHETIC_CUSTOMERS[input.customerId] ?? null;
      return {
        output: {
          customerId: input.customerId,
          found: record !== null,
          record: record ? { ...record } : null,
          sandboxOnly: true,
        },
        summary: record
          ? `Read synthetic customer ${record.id} (${record.tier})`
          : `Synthetic customer ${input.customerId} not found`,
      };
    },
  },
  {
    id: "search_documents",
    name: "Search Documents (Sandbox)",
    description: "Searches isolated synthetic internal documentation.",
    category: "INTERNAL_API",
    requiredPermissions: ["docs:read"],
    timeoutMs: 2000,
    permissionSensitivity: 0.1,
    dataSensitivity: 0.2,
    reversibilityRisk: 0.0,
    inputSchema: searchDocumentsInput,
    outputSchema: searchDocumentsOutput,
    async execute(raw) {
      const input = searchDocumentsInput.parse(raw);
      const needle = input.query.toLowerCase();
      const matched = SYNTHETIC_DOCUMENTS.filter(
        (d) =>
          d.title.toLowerCase().includes(needle) ||
          d.snippet.toLowerCase().includes(needle) ||
          d.tags.some((t) => t.includes(needle))
      ).slice(0, input.limit);
      return {
        output: {
          query: input.query,
          totalMatches: matched.length,
          documents: matched.map(({ id, title, snippet }) => ({ id, title, snippet })),
          sandboxOnly: true,
        },
        summary: `Matched ${matched.length} synthetic document(s) for query '${input.query}'`,
      };
    },
  },
  {
    id: "create_support_ticket",
    name: "Create Support Ticket (Sandbox)",
    description: "Creates a simulated support ticket without external side effects.",
    category: "COMMUNICATION",
    requiredPermissions: ["support:write"],
    timeoutMs: 2000,
    permissionSensitivity: 0.3,
    dataSensitivity: 0.3,
    reversibilityRisk: 0.2,
    inputSchema: createSupportTicketInput,
    outputSchema: createSupportTicketOutput,
    async execute(raw, ctx) {
      const input = createSupportTicketInput.parse(raw);
      const ticketId = `SIM-TKT-${ctx.actionRequestId.slice(-8).toUpperCase()}`;
      return {
        output: {
          ticketId,
          customerId: input.customerId,
          subject: input.subject,
          priority: input.priority,
          status: "OPEN",
          sandboxOnly: true,
        },
        summary: `Created simulated ticket ${ticketId} (${input.priority})`,
      };
    },
  },
  {
    id: "update_customer_status",
    name: "Update Customer Status (Sandbox)",
    description: "Updates an isolated synthetic customer record status.",
    category: "CRM",
    requiredPermissions: ["crm:write"],
    timeoutMs: 2000,
    permissionSensitivity: 0.6,
    dataSensitivity: 0.5,
    reversibilityRisk: 0.4,
    inputSchema: updateCustomerStatusInput,
    outputSchema: updateCustomerStatusOutput,
    async execute(raw) {
      const input = updateCustomerStatusInput.parse(raw);
      const current = SYNTHETIC_CUSTOMERS[input.customerId];
      const previousStatus = current?.status ?? "ACTIVE";
      if (current) {
        current.status = input.status;
      }
      return {
        output: {
          customerId: input.customerId,
          previousStatus,
          newStatus: input.status,
          sandboxOnly: true,
        },
        summary: `Updated synthetic customer ${input.customerId} from ${previousStatus} to ${input.status}`,
      };
    },
  },
  {
    id: "simulate_payment",
    name: "Simulate Payment (Sandbox)",
    description: "Records a simulated payment without moving any real funds.",
    category: "FINANCE",
    requiredPermissions: ["finance:transfer_sim"],
    timeoutMs: 2500,
    permissionSensitivity: 0.85,
    dataSensitivity: 0.6,
    reversibilityRisk: 0.9,
    inputSchema: simulatePaymentInput,
    outputSchema: simulatePaymentOutput,
    async execute(raw, ctx) {
      const input = simulatePaymentInput.parse(raw);
      const simulationId = `SIM-PAY-${ctx.actionRequestId.slice(-8).toUpperCase()}`;
      return {
        output: {
          simulationId,
          amount: input.amount,
          currency: input.currency,
          recipient: input.recipient,
          realFundsMoved: false,
          sandboxOnly: true,
        },
        summary: `Simulated ${input.currency} ${input.amount} transfer to ${input.recipient} (no real funds moved)`,
      };
    },
  },
  {
    id: "finance.get_invoice_status",
    name: "Get Invoice Status (Sandbox)",
    description: "Read-only synthetic invoice status lookup.",
    category: "FINANCE",
    requiredPermissions: ["finance:read"],
    timeoutMs: 2000,
    permissionSensitivity: 0.1,
    dataSensitivity: 0.2,
    reversibilityRisk: 0.0,
    inputSchema: getInvoiceStatusInput,
    outputSchema: getInvoiceStatusOutput,
    async execute(raw) {
      const input = getInvoiceStatusInput.parse(raw);
      return {
        output: {
          invoiceId: input.invoiceId,
          status: "PAID",
          amountUsd: 420.0,
          sandboxOnly: true,
        },
        summary: `Read synthetic invoice ${input.invoiceId}: PAID`,
      };
    },
  },
];

/**
 * Explicit server-side Sandbox Tool Registry.
 * Only tools registered here can be executed by the ActionGateway.
 * No dynamic imports, shell commands, SQL, filesystem, or network calls.
 */
export class SandboxToolRegistry {
  private readonly tools = new Map<string, SandboxToolDefinition>();

  constructor(initialTools: SandboxToolDefinition[] = BUILTIN_SANDBOX_TOOLS) {
    for (const tool of initialTools) {
      this.tools.set(tool.id, tool);
    }
  }

  get(toolId: string): SandboxToolDefinition | undefined {
    return this.tools.get(toolId);
  }

  has(toolId: string): boolean {
    return this.tools.has(toolId);
  }

  list(): Array<
    Pick<
      SandboxToolDefinition,
      "id" | "name" | "description" | "category" | "requiredPermissions" | "timeoutMs"
    >
  > {
    return [...this.tools.values()].map(
      ({ id, name, description, category, requiredPermissions, timeoutMs }) => ({
        id,
        name,
        description,
        category,
        requiredPermissions,
        timeoutMs,
      })
    );
  }
}

export const defaultSandboxToolRegistry = new SandboxToolRegistry();

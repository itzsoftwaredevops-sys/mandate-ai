import { z } from "zod";

export const ExplanationTargetTypeSchema = z.enum([
  "ACTION",
  "EVALUATION",
  "APPROVAL",
  "AUDIT_VERIFICATION",
]);
export type ExplanationTargetType = z.infer<typeof ExplanationTargetTypeSchema>;

export const RequestExplanationSchema = z
  .object({
    targetType: ExplanationTargetTypeSchema,
    targetId: z.string().trim().min(1).max(128),
    optInAiExplanation: z.boolean().default(true),
  })
  .strict();
export type RequestExplanationInput = z.infer<typeof RequestExplanationSchema>;

export const AdvisoryExplanationSchema = z
  .object({
    summary: z.string().trim().min(1).max(500),
    decisionExplanation: z.string().trim().min(1).max(1500),
    riskInterpretation: z.string().trim().min(1).max(1000),
    matchedControls: z.array(z.string().trim().min(1).max(200)).max(20),
    recommendedActions: z.array(z.string().trim().min(1).max(300)).max(10),
    confidence: z.enum(["LOW", "MEDIUM", "HIGH"]),
    limitations: z.array(z.string().trim().min(1).max(300)).max(10),
  })
  .strict();
export type AdvisoryExplanation = z.infer<typeof AdvisoryExplanationSchema>;

export const ExplanationUnavailableReasonSchema = z.enum([
  "OPTED_OUT",
  "MISSING_API_KEY",
  "RATE_LIMITED",
  "TIMEOUT",
  "PROVIDER_ERROR",
  "INVALID_MODEL_OUTPUT",
  "INPUT_TOO_LARGE",
]);
export type ExplanationUnavailableReason = z.infer<typeof ExplanationUnavailableReasonSchema>;

export interface AdvisoryExplanationEnvelope {
  status: "AVAILABLE" | "UNAVAILABLE";
  advisoryOnly: true;
  authoritative: false;
  provider: "gemini";
  model: string | null;
  cached: boolean;
  generatedAt: string;
  unavailableReason?: ExplanationUnavailableReason;
  unavailableMessage?: string;
  explanation: AdvisoryExplanation | null;
}

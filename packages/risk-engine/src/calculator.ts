import { z } from "zod";
import type { RiskLevel } from "@mandate/shared-types";

export interface RiskWeights {
  financialImpact: number;
  permissionSensitivity: number;
  dataSensitivity: number;
  reversibility: number;
  behaviouralAnomaly: number;
}

export const DEFAULT_RISK_WEIGHTS: RiskWeights = {
  financialImpact: 25,
  permissionSensitivity: 25,
  dataSensitivity: 20,
  reversibility: 15,
  behaviouralAnomaly: 15,
};

/**
 * Conservative fallback signal (0.5) applied when a factor is missing/unavailable.
 * Guarantees a missing factor NEVER silently reduces risk to 0.
 */
export const MISSING_FACTOR_CONSERVATIVE_SIGNAL = 0.5;

export const RiskWeightsSchema = z
  .object({
    financialImpact: z.number().finite().min(0).max(100),
    permissionSensitivity: z.number().finite().min(0).max(100),
    dataSensitivity: z.number().finite().min(0).max(100),
    reversibility: z.number().finite().min(0).max(100),
    behaviouralAnomaly: z.number().finite().min(0).max(100),
  })
  .strict()
  .refine(
    (w) =>
      w.financialImpact +
        w.permissionSensitivity +
        w.dataSensitivity +
        w.reversibility +
        w.behaviouralAnomaly >
      0,
    "At least one risk weight must be positive"
  );

export const RiskSignalValueSchema = z.number().finite().min(0).max(1);

export const RiskFactorSignalsSchema = z
  .object({
    financialImpact: RiskSignalValueSchema.nullable().optional(),
    permissionSensitivity: RiskSignalValueSchema.nullable().optional(),
    dataSensitivity: RiskSignalValueSchema.nullable().optional(),
    reversibility: RiskSignalValueSchema.nullable().optional(),
    behaviouralAnomaly: RiskSignalValueSchema.nullable().optional(),
  })
  .strict();

export interface RiskFactorSignals {
  /** Normalized 0..1 signal for each dimension; null/undefined triggers conservative fallback */
  financialImpact?: number | null;
  permissionSensitivity?: number | null;
  dataSensitivity?: number | null;
  reversibility?: number | null;
  behaviouralAnomaly?: number | null;
}

export type RiskFactorStatus = "OBSERVED" | "MISSING_CONSERVATIVE_FALLBACK" | "INSUFFICIENT_DATA";

export type RiskBand = "LOW" | "MODERATE" | "HIGH" | "CRITICAL";

export interface RiskBreakdownItem {
  factor: keyof RiskWeights;
  weight: number;
  signal: number;
  contribution: number;
  status: RiskFactorStatus;
  evidence: string;
}

export interface RiskAssessmentResult {
  score: number;
  /** Database-compatible RiskLevel enum (LOW | MEDIUM | HIGH | CRITICAL) */
  level: RiskLevel;
  /** Human-readable band (LOW | MODERATE | HIGH | CRITICAL) */
  band: RiskBand;
  weights: RiskWeights;
  breakdown: RiskBreakdownItem[];
  missingFactors: Array<keyof RiskWeights>;
  behavioralBaselineStatus: "AVAILABLE" | "INSUFFICIENT_DATA";
  deterministic: true;
  authoritativeForAuthorization: false;
}

export function classifyRiskLevel(score: number): RiskLevel {
  if (score >= 75) return "CRITICAL";
  if (score >= 50) return "HIGH";
  if (score >= 25) return "MEDIUM";
  return "LOW";
}

export function classifyRiskBand(score: number): RiskBand {
  if (score >= 75) return "CRITICAL";
  if (score >= 50) return "HIGH";
  if (score >= 25) return "MODERATE";
  return "LOW";
}

export interface BehavioralAnomalyInput {
  historicalActionCount: number;
  recentBurstCount: number;
  minBaselineSamples?: number;
}

/**
 * Deterministic behavioral anomaly helper.
 * Explicitly reports INSUFFICIENT_DATA when historical sample count is below threshold
 * instead of fabricating a baseline.
 */
export function evaluateBehavioralAnomalySignal(input: BehavioralAnomalyInput): {
  status: "AVAILABLE" | "INSUFFICIENT_DATA";
  signal: number | null;
  evidence: string;
} {
  const minSamples = input.minBaselineSamples ?? 5;
  if (input.historicalActionCount < minSamples) {
    return {
      status: "INSUFFICIENT_DATA",
      signal: null,
      evidence: `Insufficient behavioral history (${input.historicalActionCount}/${minSamples} baseline actions); conservative fallback applied.`,
    };
  }
  const normalized = Math.min(1, Math.max(0, input.recentBurstCount / 20));
  return {
    status: "AVAILABLE",
    signal: Number(normalized.toFixed(4)),
    evidence: `Observed ${input.recentBurstCount} recent actions against ${input.historicalActionCount} historical actions.`,
  };
}

/**
 * Computes a transparent, deterministic 0–100 risk score from configurable factor weights.
 *
 * Security invariants:
 * - Pure & reproducible: identical inputs always yield identical outputs; never calls Gemini.
 * - Missing inputs NEVER silently reduce risk (conservative 0.5 fallback is applied and flagged).
 * - Risk scoring is strictly separated from policy authorization (`authoritativeForAuthorization: false`).
 */
export function calculateRiskScore(
  signals: RiskFactorSignals,
  weights: RiskWeights = DEFAULT_RISK_WEIGHTS,
  evidenceOverrides: Partial<Record<keyof RiskWeights, string>> = {}
): RiskAssessmentResult {
  const validatedSignals = RiskFactorSignalsSchema.parse(signals);
  const validatedWeights = RiskWeightsSchema.parse(weights);

  const keys: Array<keyof RiskWeights> = [
    "financialImpact",
    "permissionSensitivity",
    "dataSensitivity",
    "reversibility",
    "behaviouralAnomaly",
  ];

  const totalWeight = keys.reduce((sum, key) => sum + validatedWeights[key], 0);
  const scale = 100 / totalWeight;

  const missingFactors: Array<keyof RiskWeights> = [];

  const breakdown: RiskBreakdownItem[] = keys.map((factor) => {
    const rawValue = validatedSignals[factor];
    const isMissing = rawValue === undefined || rawValue === null;

    let status: RiskFactorStatus = "OBSERVED";
    let signal: number;
    let evidence: string;

    if (isMissing) {
      missingFactors.push(factor);
      signal = MISSING_FACTOR_CONSERVATIVE_SIGNAL;
      status = factor === "behaviouralAnomaly" ? "INSUFFICIENT_DATA" : "MISSING_CONSERVATIVE_FALLBACK";
      evidence =
        evidenceOverrides[factor] ??
        (factor === "behaviouralAnomaly"
          ? "Insufficient behavioral baseline data; conservative 0.50 fallback applied."
          : `Missing '${factor}' signal; conservative ${MISSING_FACTOR_CONSERVATIVE_SIGNAL.toFixed(2)} fallback applied so missing data never reduces risk.`);
    } else {
      signal = rawValue;
      evidence =
        evidenceOverrides[factor] ??
        `Observed deterministic '${factor}' signal = ${signal.toFixed(2)}.`;
    }

    const weight = validatedWeights[factor];
    const contribution = Number((signal * weight * scale).toFixed(2));
    return {
      factor,
      weight,
      signal,
      contribution,
      status,
      evidence,
    };
  });

  const rawScore = breakdown.reduce((sum, item) => sum + item.contribution, 0);
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  return {
    score,
    level: classifyRiskLevel(score),
    band: classifyRiskBand(score),
    weights: validatedWeights,
    breakdown,
    missingFactors,
    behavioralBaselineStatus:
      validatedSignals.behaviouralAnomaly === undefined ||
      validatedSignals.behaviouralAnomaly === null
        ? "INSUFFICIENT_DATA"
        : "AVAILABLE",
    deterministic: true,
    authoritativeForAuthorization: false,
  };
}

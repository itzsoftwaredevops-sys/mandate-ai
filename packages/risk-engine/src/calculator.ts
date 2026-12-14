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

export interface RiskFactorSignals {
  /** Normalized 0..1 signal for each dimension */
  financialImpact: number;
  permissionSensitivity: number;
  dataSensitivity: number;
  reversibility: number;
  behaviouralAnomaly: number;
}

export interface RiskBreakdownItem {
  factor: keyof RiskWeights;
  weight: number;
  signal: number;
  contribution: number;
}

export interface RiskAssessmentResult {
  score: number;
  level: RiskLevel;
  weights: RiskWeights;
  breakdown: RiskBreakdownItem[];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function classifyRiskLevel(score: number): RiskLevel {
  if (score >= 75) return "CRITICAL";
  if (score >= 50) return "HIGH";
  if (score >= 25) return "MEDIUM";
  return "LOW";
}

/**
 * Computes a transparent 0-100 risk score from configurable factor weights.
 * Risk scoring is intentionally separated from policy authorization:
 * high risk can escalate ALLOW to REQUIRE_APPROVAL, while explicit DENY always wins.
 */
export function calculateRiskScore(
  signals: RiskFactorSignals,
  weights: RiskWeights = DEFAULT_RISK_WEIGHTS
): RiskAssessmentResult {
  const keys: Array<keyof RiskWeights> = [
    "financialImpact",
    "permissionSensitivity",
    "dataSensitivity",
    "reversibility",
    "behaviouralAnomaly",
  ];

  const totalWeight = keys.reduce((sum, key) => sum + Math.max(0, weights[key]), 0);
  const scale = totalWeight > 0 ? 100 / totalWeight : 0;

  const breakdown: RiskBreakdownItem[] = keys.map((factor) => {
    const normalizedSignal = clamp01(signals[factor]);
    const weight = Math.max(0, weights[factor]);
    const contribution = Number((normalizedSignal * weight * scale).toFixed(2));
    return {
      factor,
      weight,
      signal: normalizedSignal,
      contribution,
    };
  });

  const rawScore = breakdown.reduce((sum, item) => sum + item.contribution, 0);
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  return {
    score,
    level: classifyRiskLevel(score),
    weights,
    breakdown,
  };
}

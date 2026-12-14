import { describe, expect, it } from "vitest";
import { calculateRiskScore, DEFAULT_RISK_WEIGHTS } from "./calculator";

describe("calculateRiskScore", () => {
  it("computes bounded 0-100 score with default illustrative weights summing to 100", () => {
    const total =
      DEFAULT_RISK_WEIGHTS.financialImpact +
      DEFAULT_RISK_WEIGHTS.permissionSensitivity +
      DEFAULT_RISK_WEIGHTS.dataSensitivity +
      DEFAULT_RISK_WEIGHTS.reversibility +
      DEFAULT_RISK_WEIGHTS.behaviouralAnomaly;
    expect(total).toBe(100);

    const maxRisk = calculateRiskScore({
      financialImpact: 1,
      permissionSensitivity: 1,
      dataSensitivity: 1,
      reversibility: 1,
      behaviouralAnomaly: 1,
    });
    expect(maxRisk.score).toBe(100);
    expect(maxRisk.level).toBe("CRITICAL");

    const lowRisk = calculateRiskScore({
      financialImpact: 0.1,
      permissionSensitivity: 0.1,
      dataSensitivity: 0.1,
      reversibility: 0.1,
      behaviouralAnomaly: 0,
    });
    expect(lowRisk.score).toBeLessThan(25);
    expect(lowRisk.level).toBe("LOW");
  });
});

import { describe, expect, it } from "vitest";
import {
  calculateRiskScore,
  classifyRiskBand,
  DEFAULT_RISK_WEIGHTS,
  evaluateBehavioralAnomalySignal,
} from "./calculator";

describe("Deterministic Risk Engine (Phase 5)", () => {
  it("produces stable reproducible scores across identical inputs and maps bands accurately", () => {
    const total =
      DEFAULT_RISK_WEIGHTS.financialImpact +
      DEFAULT_RISK_WEIGHTS.permissionSensitivity +
      DEFAULT_RISK_WEIGHTS.dataSensitivity +
      DEFAULT_RISK_WEIGHTS.reversibility +
      DEFAULT_RISK_WEIGHTS.behaviouralAnomaly;
    expect(total).toBe(100);

    const signals = {
      financialImpact: 0.8,
      permissionSensitivity: 0.6,
      dataSensitivity: 0.5,
      reversibility: 0.4,
      behaviouralAnomaly: 0.2,
    };

    const r1 = calculateRiskScore(signals);
    const r2 = calculateRiskScore(signals);
    expect(r1).toEqual(r2);
    expect(r1.score).toBe(54);
    expect(r1.level).toBe("HIGH");
    expect(r1.band).toBe("HIGH");
    expect(r1.deterministic).toBe(true);
    expect(r1.authoritativeForAuthorization).toBe(false);

    expect(classifyRiskBand(0)).toBe("LOW");
    expect(classifyRiskBand(24)).toBe("LOW");
    expect(classifyRiskBand(25)).toBe("MODERATE");
    expect(classifyRiskBand(49)).toBe("MODERATE");
    expect(classifyRiskBand(50)).toBe("HIGH");
    expect(classifyRiskBand(74)).toBe("HIGH");
    expect(classifyRiskBand(75)).toBe("CRITICAL");
    expect(classifyRiskBand(100)).toBe("CRITICAL");
  });

  it("handles missing factors conservatively (never silently reducing risk to 0)", () => {
    const withZero = calculateRiskScore({
      financialImpact: 0,
      permissionSensitivity: 0,
      dataSensitivity: 0,
      reversibility: 0,
      behaviouralAnomaly: 0,
    });
    const withMissing = calculateRiskScore({
      financialImpact: 0,
      permissionSensitivity: 0,
      dataSensitivity: null,
      reversibility: undefined,
      behaviouralAnomaly: null,
    });

    expect(withZero.score).toBe(0);
    expect(withMissing.score).toBeGreaterThan(withZero.score);
    expect(withMissing.missingFactors).toEqual([
      "dataSensitivity",
      "reversibility",
      "behaviouralAnomaly",
    ]);
    expect(withMissing.behavioralBaselineStatus).toBe("INSUFFICIENT_DATA");
  });

  it("reports explicit INSUFFICIENT_DATA for behavioral anomaly without baseline history", () => {
    const noHistory = evaluateBehavioralAnomalySignal({
      historicalActionCount: 2,
      recentBurstCount: 1,
    });
    expect(noHistory.status).toBe("INSUFFICIENT_DATA");
    expect(noHistory.signal).toBeNull();

    const withHistory = evaluateBehavioralAnomalySignal({
      historicalActionCount: 25,
      recentBurstCount: 10,
    });
    expect(withHistory.status).toBe("AVAILABLE");
    expect(withHistory.signal).toBe(0.5);
  });

  it("rejects invalid signal ranges and non-finite weights", () => {
    expect(() =>
      calculateRiskScore({
        financialImpact: 1.5,
        permissionSensitivity: 0.2,
        dataSensitivity: 0.2,
        reversibility: 0.2,
        behaviouralAnomaly: 0.2,
      })
    ).toThrow();

    expect(() =>
      calculateRiskScore(
        { financialImpact: 0.5 },
        {
          financialImpact: 0,
          permissionSensitivity: 0,
          dataSensitivity: 0,
          reversibility: 0,
          behaviouralAnomaly: 0,
        }
      )
    ).toThrow();
  });
});

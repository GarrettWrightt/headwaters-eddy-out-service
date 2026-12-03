import { describe, it, expect } from "vitest";
import { assessAssurance, type AssuranceEntry } from "../../shared/assurance";

const e = (over: Partial<AssuranceEntry>): AssuranceEntry => ({
  id: Math.random().toString(36), scope: 1, description: "x", totalCo2e: 100000, evidenceReference: "invoice-1",
  verificationStatus: "internal_review", emissionFactorId: "f1", customFactorSource: null, factorSnapshot: { source: "DESNZ" },
  dataQuality: "measured", uncertaintyPct: 5, ...over,
});

describe("assurance readiness", () => {
  it("is assurance-ready when signed off with full evidence", () => {
    const r = assessAssurance({ entries: [e({}), e({ scope: 2 })], signedOff: true, boundaryDecisionCount: 4, baseYear: "2024" });
    expect(r.grade).toBe("Assurance-ready");
    expect(r.score).toBeGreaterThanOrEqual(90);
    expect(r.checks.every((c) => c.passed)).toBe(true);
  });

  it("blocks on missing evidence and sign-off, weighted by emissions", () => {
    const r = assessAssurance({
      entries: [e({ id: "big", totalCo2e: 900000, evidenceReference: null }), e({ id: "small", totalCo2e: 100000 })],
      signedOff: false, boundaryDecisionCount: 0, baseYear: null,
    });
    expect(r.grade).toBe("Not ready");
    const evidence = r.checks.find((c) => c.id === "evidence")!;
    expect(evidence.passed).toBe(false);
    expect(evidence.entryIds).toEqual(["big"]);
    expect(evidence.detail).toMatch(/90% of emissions/);
    expect(r.checks.find((c) => c.id === "signoff")!.passed).toBe(false);
  });

  it("flags unverified and estimated shares", () => {
    const r = assessAssurance({
      entries: [e({ totalCo2e: 800000, verificationStatus: "unverified", dataQuality: "estimated" }), e({ totalCo2e: 200000 })],
      signedOff: true, boundaryDecisionCount: 2, baseYear: "2024",
    });
    expect(r.checks.find((c) => c.id === "verification")!.passed).toBe(false);
    expect(r.checks.find((c) => c.id === "estimates")!.passed).toBe(false);
  });
});

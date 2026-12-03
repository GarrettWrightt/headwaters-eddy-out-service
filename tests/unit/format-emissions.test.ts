/**
 * Unit tests for the emission number formatters in client/src/lib/utils.ts.
 *
 * The important behaviour under test is formatEmissionsSet: a group of figures
 * (Scope 1/2/3) must render in ONE shared unit so they stay comparable. The
 * per-value formatEmissions would otherwise show a 5,340 kg scope in tonnes
 * next to a 340 kg scope in kilograms, which reads as if the smaller number
 * were larger.
 */
import { describe, it, expect } from "vitest";
import { formatEmissions, formatEmissionsSet } from "../../client/src/lib/utils";

describe("formatEmissions", () => {
  it("auto-scales a single value by magnitude", () => {
    expect(formatEmissions(0).full).toBe("0 kgCO2e");
    expect(formatEmissions(340.8).unit).toBe("kgCO2e");
    expect(formatEmissions(5340).unit).toBe("tCO2e");
  });
});

describe("formatEmissionsSet", () => {
  it("shares one unit across the set, chosen from the largest value", () => {
    const [s1, s2, s3] = formatEmissionsSet([5340, 340.8, 121.5]);
    expect(s1.unit).toBe("tCO2e");
    expect(s2.unit).toBe("tCO2e");
    expect(s3.unit).toBe("tCO2e");
    // and uses one shared precision
    expect(s1.value).toBe("5.34");
    expect(s2.value).toBe("0.34");
    expect(s3.value).toBe("0.12");
  });

  it("stays in kgCO2e when every value is below one tonne", () => {
    const fmts = formatEmissionsSet([900, 340.8, 10]);
    expect(fmts.map((f) => f.unit)).toEqual(["kgCO2e", "kgCO2e", "kgCO2e"]);
  });

  it("promotes to ktCO2e only above a million kg", () => {
    const [big] = formatEmissionsSet([2_500_000, 1000]);
    expect(big.unit).toBe("ktCO2e");
  });

  it("handles an all-zero set without throwing", () => {
    const fmts = formatEmissionsSet([0, 0, 0]);
    expect(fmts.map((f) => f.full)).toEqual(["0 kgCO2e", "0 kgCO2e", "0 kgCO2e"]);
  });

  it("keeps negative values signed in the shared unit", () => {
    const [a, b] = formatEmissionsSet([-5340, 1200]);
    expect(a.unit).toBe("tCO2e");
    expect(a.value.startsWith("-")).toBe(true);
    expect(b.unit).toBe("tCO2e");
  });
});

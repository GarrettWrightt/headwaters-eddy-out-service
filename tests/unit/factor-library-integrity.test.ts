/**
 * Every factor the app loads must trace to the published library, with the
 * same value after the documented gas-to-CO2e step (AR6: CH4 27, N2O 273).
 * The library itself is checked against the publisher files by
 * data/factor-library/verify_factors.py.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const lib = JSON.parse(readFileSync(join(process.cwd(), "data", "factor-library", "emission_factors.json"), "utf-8"));
const app = JSON.parse(readFileSync(join(process.cwd(), "data", "emission_factors.json"), "utf-8")).factors as any[];
const byId = new Map<string, any>(lib.factors.map((r: any) => [r.id, r]));
const GWP: Record<string, number> = { CH4: 27, N2O: 273 };
const kg = (r: any) => r.factor * (/^g(\s|$)|^g co/i.test(String(r.unit_numerator).trim()) ? 0.001 : 1);

describe("factor library integrity", () => {
  it("traces every app factor to published rows with an identical value", () => {
    const problems: string[] = [];
    const gwpByRow = new Map<number, any>(lib.gwp_values.filter((g: any) => g.source_id === "efhub2026").map((g: any) => [g.source_row, g]));
    for (const a of app) {
      if (a.libraryId.startsWith("efhub2026.gwp.r")) {
        // Refrigerants: the factor is the published AR6 GWP itself.
        const g = gwpByRow.get(Number(a.libraryId.slice("efhub2026.gwp.r".length)));
        if (!g || g.gwp_100yr !== a.co2eFactor || !a.activityType.startsWith(g.gas)) problems.push(`${a.libraryId}: GWP mismatch`);
        continue;
      }
      const rows = a.libraryId.split("#")[0].split("+").map((id: string) => byId.get(id));
      if (rows.some((r: any) => !r)) { problems.push(`${a.libraryId}: unknown library id`); continue; }
      let expected = 0;
      if (rows.length === 1 && /co2e/i.test(rows[0].gas)) expected = kg(rows[0]);
      else for (const r of rows) {
        const gas = String(r.gas).toUpperCase();
        const w = gas.startsWith("CO2") ? 1 : gas.startsWith("CH4") ? GWP.CH4 : gas.startsWith("N2O") ? GWP.N2O : NaN;
        expected += kg(r) * w;
      }
      if (!(Math.abs(expected - a.co2eFactor) <= Math.max(1e-6, 1e-4 * Math.abs(expected)))) problems.push(`${a.libraryId}: app ${a.co2eFactor} vs published ${expected}`);
    }
    expect(problems).toEqual([]);
  });

  it("keeps provenance on every factor", () => {
    const missing = app.filter((a) => !a.sourceFile || !a.sourceFileSha256 || !a.sourceLocation || !a.sourceLicense || !a.source);
    expect(missing.map((a) => a.libraryId)).toEqual([]);
  });

  it("matches the advertised count of distinct published factors", () => {
    const distinct = new Set(app.map((a) => a.libraryId.split("#")[0])).size;
    expect(distinct).toBeGreaterThanOrEqual(4500);
  });
});

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  bestFactorForLocation, effectiveSubregion, locationCodes, normalizeProjectLocation, describeLocation,
  type ProjectLocation, type RankableFactor,
} from "../../shared/locations";
import { activityUnitsCompatible, isKnownActivityUnit } from "../../shared/activity-units";

type LibFactor = RankableFactor & { activityType: string; unit: string; scopeCategory: string | null; co2eFactor: number; source: string };
const library = JSON.parse(readFileSync(join(process.cwd(), "data", "emission_factors.json"), "utf-8")) as { factors: LibFactor[] };
const factors = library.factors;

/** What the best-match endpoint does: filter by category, unit and activity, then rank by location. */
function pick(category: string, loc: ProjectLocation, opts: { unit?: string; activity?: string } = {}) {
  let c = factors.filter((f) => f.scopeCategory === category);
  if (opts.unit) c = c.filter((f) => activityUnitsCompatible(opts.unit!, f.unit));
  if (opts.activity) c = c.filter((f) => f.activityType.toLowerCase().includes(opts.activity!));
  return bestFactorForLocation(c, loc);
}

describe("project location codes", () => {
  it("derives the dominant eGRID subregion from a US state and flags multi-subregion states", () => {
    expect(effectiveSubregion({ country: "US", stateProvince: "WA" })).toEqual({ code: "NWPP", approximate: false });
    expect(effectiveSubregion({ country: "US", stateProvince: "MT" })).toEqual({ code: "NWPP", approximate: true });
    expect(effectiveSubregion({ country: "US", stateProvince: "MT", gridSubregion: "MROW" })).toEqual({ code: "MROW", approximate: false });
    expect(locationCodes({ country: "CA", stateProvince: "bc" })).toEqual(["CA-BC", "CA"]);
    expect(locationCodes({ country: "DE", stateProvince: "BY" })).toEqual(["DE"]);
    expect(locationCodes({})).toEqual([]);
    expect(describeLocation({ country: "US", stateProvince: "MT" })).toBe("Montana, United States, eGRID NWPP (from state; confirm by ZIP)");
  });

  it("validates and cleans locations", () => {
    expect(normalizeProjectLocation({ country: "us", stateProvince: "mt", gridSubregion: "mrow" })).toEqual({ value: { country: "US", stateProvince: "MT", gridSubregion: "MROW" } });
    expect(normalizeProjectLocation({ country: "US", stateProvince: "MT", gridSubregion: "CAMX" }).error).toMatch(/does not serve MT/);
    expect(normalizeProjectLocation({ country: "US", stateProvince: "BC" }).error).toMatch(/not a state or province/);
    expect(normalizeProjectLocation({ country: "ZZ" }).error).toMatch(/Unknown country/);
    expect(normalizeProjectLocation({ country: "GB", stateProvince: "XX", gridSubregion: "NWPP" })).toEqual({ value: { country: "GB", stateProvince: null, gridSubregion: null } });
  });
});

describe("automatic factor selection from the project location (real library)", () => {
  it("every library unit is understood by the unit converter", () => {
    const unknown = [...new Set(factors.map((f) => f.unit))].filter((u) => !isKnownActivityUnit(u));
    expect(unknown).toEqual([]);
  });

  it("US project in Montana gets the eGRID NWPP grid factor; choosing MROW switches it", () => {
    const mt = pick("purchased_electricity", { country: "US", stateProvince: "MT" }, { unit: "kWh" });
    expect(mt.auto).toBe(true);
    expect(mt.rank?.match).toBe("subnational");
    expect(mt.factor?.regionCode).toBe("US-eGRID-NWPP");
    const mrow = pick("purchased_electricity", { country: "US", stateProvince: "MT", gridSubregion: "MROW" }, { unit: "kWh" });
    expect(mrow.factor?.regionCode).toBe("US-eGRID-MROW");
  });

  it("US project with no state gets the US average, not Ember", () => {
    const us = pick("purchased_electricity", { country: "US" }, { unit: "kWh" });
    expect(us.auto).toBe(true);
    expect(us.factor?.activityType).toMatch(/US average/);
    expect(us.factor?.source).not.toBe("Ember");
  });

  it("Canadian project in BC gets the final-year BC consumption intensity", () => {
    const bc = pick("purchased_electricity", { country: "CA", stateProvince: "BC" }, { unit: "kWh" });
    expect(bc.auto).toBe(true);
    expect(bc.factor?.regionCode).toBe("CA-BC");
    expect(bc.factor?.activityType).toMatch(/consumption intensity, 2023\)/);
  });

  it("UK project gets the DESNZ UK grid factor", () => {
    const gb = pick("purchased_electricity", { country: "GB" }, { unit: "kWh" });
    expect(gb.auto).toBe(true);
    expect(gb.factor?.source).toBe("UK DESNZ");
    expect(gb.factor?.co2eFactor).toBe(0.13096);
  });

  it("countries without an official factor fall back to Ember, labelled as lifecycle", () => {
    const de = pick("purchased_electricity", { country: "DE" }, { unit: "kWh" });
    expect(de.auto).toBe(true);
    expect(de.rank?.match).toBe("fallback");
    expect(de.factor?.source).toBe("Ember");
    expect(de.rank?.label).toMatch(/lifecycle/);
  });

  it("matches fuels by country: US natural gas from the Hub, UK from DESNZ", () => {
    const us = pick("stationary_combustion", { country: "US", stateProvince: "TX" }, { unit: "US therms", activity: "natural gas" });
    expect(us.factor?.source).toBe("Cornerstone Emission Factors Hub");
    expect(us.factor?.activityType).toBe("Natural Gas");
    const gb = pick("stationary_combustion", { country: "GB" }, { unit: "kWh", activity: "natural gas" });
    expect(gb.factor?.source).toBe("UK DESNZ");
  });

  it("never auto-selects a CH4 + N2O-only factor", () => {
    const partial = factors.filter((f) => f.gasCoverage === "ch4_n2o").slice(0, 5);
    const r = bestFactorForLocation(partial, { country: "US" });
    expect(r.auto).toBe(false);
  });

  it("does not auto-select when the project has no location or only proxies exist", () => {
    expect(pick("purchased_electricity", {}, { unit: "kWh" }).auto).toBe(false);
    // Spend factors exist only for the US; a German project gets them as a proxy, not automatically.
    const spend = pick("cat1_purchased_goods", { country: "DE" }, { unit: "USD" });
    expect(spend.rank?.match).toBe("proxy");
    expect(spend.auto).toBe(false);
  });
});

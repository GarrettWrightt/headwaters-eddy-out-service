/**
 * Project locations and location-based emission factor matching.
 *
 * A project's location (country, plus state/province, plus US eGRID subregion)
 * decides which library factor Headwaters picks automatically:
 *
 *   1. Sub-national factor for the exact grid region (US eGRID subregion, Canadian province)
 *   2. Official national factor (US Hub/eGRID US average, UK DESNZ, Canada ECCC)
 *   3. Ember country grid intensity (lifecycle basis): only where no official factor exists
 *   4. A proxy from another country (UK DESNZ first outside North America): offered, never auto-selected
 *
 * Partial factors (CH4 + N2O only) are never auto-selected.
 */
import countriesJson from "./countries.json";

export interface Country { iso2: string; iso3: string; name: string }
export const COUNTRIES: Country[] = countriesJson as Country[];
const countryByCode = new Map(COUNTRIES.map((c) => [c.iso2, c]));
export function countryName(code?: string | null): string {
  return (code && countryByCode.get(code.toUpperCase())?.name) || code || "";
}

export const US_STATES: Array<{ code: string; name: string }> = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"],
  ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"], ["DC", "District of Columbia"], ["FL", "Florida"],
  ["GA", "Georgia"], ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"],
  ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"], ["MD", "Maryland"],
  ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"], ["MO", "Missouri"],
  ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"],
  ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"],
  ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"], ["PR", "Puerto Rico"], ["RI", "Rhode Island"],
  ["SC", "South Carolina"], ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"],
  ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
].map(([code, name]) => ({ code, name }));

export const CA_PROVINCES: Array<{ code: string; name: string }> = [
  ["AB", "Alberta"], ["BC", "British Columbia"], ["MB", "Manitoba"], ["NB", "New Brunswick"],
  ["NL", "Newfoundland and Labrador"], ["NS", "Nova Scotia"], ["NT", "Northwest Territories"], ["NU", "Nunavut"],
  ["ON", "Ontario"], ["PE", "Prince Edward Island"], ["QC", "Quebec"], ["SK", "Saskatchewan"], ["YT", "Yukon"],
].map(([code, name]) => ({ code, name }));

/** eGRID subregions with factors in the library (eGRID2024 names). */
export const EGRID_SUBREGIONS: Record<string, string> = {
  AKGD: "ASCC Alaska Grid", AKMS: "ASCC Miscellaneous", AZNM: "WECC Southwest", CAMX: "WECC California",
  ERCT: "ERCOT All", FRCC: "FRCC All", HIMS: "HICC Miscellaneous", HIOA: "HICC Oahu", MROE: "MRO East",
  MROW: "MRO West", NEWE: "NPCC New England", NWPP: "WECC Northwest", NYCW: "NPCC NYC/Westchester",
  NYLI: "NPCC Long Island", NYUP: "NPCC Upstate NY", PRMS: "Puerto Rico Miscellaneous", RFCE: "RFC East",
  RFCM: "RFC Michigan", RFCW: "RFC West", RMPA: "WECC Rockies", SPNO: "SPP North", SPSO: "SPP South",
  SRMV: "SERC Mississippi Valley", SRMW: "SERC Midwest", SRSO: "SERC South", SRTV: "SERC Tennessee Valley",
  SRVC: "SERC Virginia/Carolina",
};

/**
 * US state -> eGRID subregion(s), dominant first. EPA publishes no official
 * crosswalk because grid boundaries do not follow state lines; this is a
 * load-based approximation. Where a state lists several, confirm the subregion
 * for the site's ZIP code with EPA Power Profiler (https://www.epa.gov/egrid/power-profiler).
 */
export const STATE_TO_SUBREGION: Record<string, string[]> = {
  AL: ["SRSO"], AK: ["AKGD", "AKMS"], AZ: ["AZNM"], AR: ["SRMV"], CA: ["CAMX"], CO: ["RMPA"], CT: ["NEWE"],
  DE: ["RFCE"], DC: ["RFCE"], FL: ["FRCC"], GA: ["SRSO"], HI: ["HIOA", "HIMS"], ID: ["NWPP"],
  IL: ["SRMW", "RFCW"], IN: ["RFCW"], IA: ["MROW"], KS: ["SPNO"], KY: ["SRTV", "RFCW"], LA: ["SRMV"],
  ME: ["NEWE"], MD: ["RFCE"], MA: ["NEWE"], MI: ["RFCM", "MROE"], MN: ["MROW"], MS: ["SRMV"],
  MO: ["SRMW", "SPNO"], MT: ["NWPP", "MROW"], NE: ["MROW"], NV: ["NWPP", "AZNM"], NH: ["NEWE"], NJ: ["RFCE"],
  NM: ["AZNM"], NY: ["NYUP", "NYCW", "NYLI"], NC: ["SRVC"], ND: ["MROW"], OH: ["RFCW"], OK: ["SPSO"],
  OR: ["NWPP"], PA: ["RFCE", "RFCW"], PR: ["PRMS"], RI: ["NEWE"], SC: ["SRVC"], SD: ["MROW"], TN: ["SRTV"],
  TX: ["ERCT", "SPSO", "SRMV", "AZNM"], UT: ["NWPP"], VT: ["NEWE"], VA: ["SRVC", "RFCE"], WA: ["NWPP"],
  WV: ["RFCW"], WI: ["MROE", "MROW"], WY: ["RMPA", "NWPP"],
};

export interface ProjectLocation {
  country?: string | null;
  stateProvince?: string | null;
  gridSubregion?: string | null;
}

export function subdivisionsFor(country?: string | null) {
  const c = (country || "").toUpperCase();
  return c === "US" ? US_STATES : c === "CA" ? CA_PROVINCES : [];
}

export function subregionOptions(state?: string | null): string[] {
  return STATE_TO_SUBREGION[(state || "").toUpperCase()] || [];
}

/** Effective eGRID subregion: the saved choice, or the state's dominant subregion. */
export function effectiveSubregion(loc: ProjectLocation): { code: string | null; approximate: boolean } {
  if ((loc.country || "").toUpperCase() !== "US") return { code: null, approximate: false };
  const saved = (loc.gridSubregion || "").toUpperCase();
  if (saved && EGRID_SUBREGIONS[saved]) return { code: saved, approximate: false };
  const options = subregionOptions(loc.stateProvince);
  return { code: options[0] || null, approximate: options.length > 1 };
}

/** Region codes from most to least specific, e.g. ["US-eGRID-NWPP", "US"] or ["CA-BC", "CA"]. */
export function locationCodes(loc: ProjectLocation): string[] {
  const country = (loc.country || "").toUpperCase();
  if (!country) return [];
  const codes: string[] = [];
  if (country === "US") {
    const sub = effectiveSubregion(loc).code;
    if (sub) codes.push(`US-eGRID-${sub}`);
  } else if (country === "CA" && loc.stateProvince) {
    codes.push(`CA-${loc.stateProvince.toUpperCase()}`);
  }
  codes.push(country);
  return codes;
}

export function describeLocation(loc: ProjectLocation): string {
  const country = (loc.country || "").toUpperCase();
  if (!country) return "";
  const parts: string[] = [];
  const sub = subdivisionsFor(country).find((s) => s.code === (loc.stateProvince || "").toUpperCase());
  if (sub) parts.push(sub.name);
  parts.push(countryName(country));
  const grid = effectiveSubregion(loc);
  if (grid.code) parts.push(`eGRID ${grid.code}${grid.approximate ? " (from state; confirm by ZIP)" : ""}`);
  return parts.join(", ");
}

export type LocationMatch = "subnational" | "country" | "fallback" | "proxy" | "none";

/** Minimal factor shape the ranking needs (an EmissionFactor satisfies it). */
export interface RankableFactor {
  country?: string | null;
  region?: string | null;
  regionCode?: string | null;
  source?: string | null;
  activityType?: string | null;
  gasCoverage?: string | null;
  isActive?: boolean | null;
  isMarketBased?: boolean | null;
}

export interface FactorRank { score: number; match: LocationMatch; label: string }

const isEmber = (f: RankableFactor) => (f.source || "").toLowerCase() === "ember";

/** Score one factor against a project location. Higher is a better fit. */
export function rankFactorForLocation(f: RankableFactor, loc: ProjectLocation): FactorRank {
  const codes = locationCodes(loc);
  const country = codes[codes.length - 1];
  const fCountry = (f.country || "").toUpperCase();
  const fCode = (f.regionCode || fCountry).toUpperCase();
  const isSubnationalFactor = fCode.includes("-");
  let score = 0;
  let match: LocationMatch = "none";
  let label = f.region || "";

  if (country && codes.length > 1 && fCode === codes[0].toUpperCase()) {
    score = 100; match = "subnational";
  } else if (country && fCountry === country) {
    if (isSubnationalFactor) {
      // Same country, different grid region or province: usable only as a proxy.
      score = 10; match = "proxy";
    } else if (isEmber(f)) {
      score = 40; match = "fallback";
      label = `${f.region} (Ember lifecycle grid average; no official national factor in the library)`;
    } else {
      score = 60; match = "country";
    }
  } else if (country) {
    // Outside the project's country. Prefer UK DESNZ as the proxy outside North America.
    score = isSubnationalFactor ? 0 : fCountry === "GB" && !["US", "CA"].includes(country) ? 15 : fCountry === "US" ? 8 : 5;
    match = "proxy";
  }

  if (f.gasCoverage === "ch4_n2o") score -= 200; // never a complete factor on its own
  if (f.gasCoverage === "co2") score -= 1;
  if (/preliminary/i.test(f.activityType || "")) score -= 3;
  if (/consumption intensity/i.test(f.activityType || "")) score += 2; // ECCC: includes T&D losses, fits scope 2
  if (f.isMarketBased) score -= 2;
  return { score, match, label };
}

export interface BestFactor<T> { factor: T | null; rank: FactorRank | null; auto: boolean; ranked: Array<{ factor: T; rank: FactorRank }> }

/**
 * Rank candidates for a location. `auto` is true only when the top factor is a
 * sub-national, national or Ember match, is complete, and beats the runner-up,
 * so it is safe to fill in without asking.
 */
export function bestFactorForLocation<T extends RankableFactor>(candidates: T[], loc: ProjectLocation): BestFactor<T> {
  const ranked = candidates
    .filter((f) => f.isActive !== false)
    .map((factor) => ({ factor, rank: rankFactorForLocation(factor, loc) }))
    .sort((a, b) => b.rank.score - a.rank.score);
  const top = ranked[0];
  if (!top) return { factor: null, rank: null, auto: false, ranked };
  const runnerUp = ranked[1];
  const auto = ["subnational", "country", "fallback"].includes(top.rank.match) && top.rank.score > 0 &&
    (!runnerUp || runnerUp.rank.score < top.rank.score);
  return { factor: top.factor, rank: top.rank, auto, ranked };
}

/** Legacy three-way label used by existing UI badges. */
export function legacyMatchType(match: LocationMatch | undefined): "country" | "regional" | "global" {
  return match === "subnational" || match === "country" || match === "fallback" ? "country" : match === "proxy" ? "regional" : "global";
}

/**
 * Normalize and check a project location. Returns cleaned values or an error
 * message. A state/province is kept only for the US and Canada; an eGRID
 * subregion only for the US, and only one of the state's listed subregions.
 */
export function normalizeProjectLocation(loc: ProjectLocation): { value: Required<ProjectLocation>; error?: string } {
  const country = loc.country ? loc.country.trim().toUpperCase() : null;
  let stateProvince = loc.stateProvince ? loc.stateProvince.trim().toUpperCase() : null;
  let gridSubregion = loc.gridSubregion ? loc.gridSubregion.trim().toUpperCase() : null;
  const value = () => ({ country, stateProvince, gridSubregion });
  if (country && !countryByCode.has(country)) return { value: value(), error: `Unknown country code "${country}". Use an ISO 3166 two-letter code.` };
  const subs = subdivisionsFor(country);
  if (!subs.length) stateProvince = null;
  if (stateProvince && !subs.some((s) => s.code === stateProvince)) return { value: value(), error: `"${stateProvince}" is not a state or province of ${countryName(country)}.` };
  if (country !== "US") gridSubregion = null;
  if (gridSubregion) {
    if (!EGRID_SUBREGIONS[gridSubregion]) return { value: value(), error: `Unknown eGRID subregion "${gridSubregion}".` };
    const allowed = subregionOptions(stateProvince);
    if (stateProvince && allowed.length && !allowed.includes(gridSubregion)) {
      return { value: value(), error: `eGRID ${gridSubregion} does not serve ${stateProvince}. Choose one of: ${allowed.join(", ")}.` };
    }
  }
  return { value: value() };
}

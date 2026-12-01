import { activityUnitsCompatible, convertActivity, isKnownActivityUnit } from "./activity-units";
import { describeLocation, rankFactorForLocation, type LocationMatch, type ProjectLocation, type RankableFactor } from "./locations";
import { suggestForAccount } from "./spend-categorizer";

/**
 * Recommend the best factor for what the user entered.
 *
 * The method follows from the inputs:
 *  - a currency unit            → spend-based (lowest tier; US supply-chain factors, 2024 USD)
 *  - Scope 2 electricity        → location-based grid factor; market-based comes from contractual instruments
 *  - any other physical unit    → activity-based (fuel, distance, mass, energy)
 *
 * Candidates must be in the chosen category and convertible from the entered unit.
 * They are ranked by location fit, how well the factor's activity matches the
 * description, and completeness (all gases beat CO2-only; CH4/N2O-only rows never win).
 */
export type FactorMethod = "spend" | "location" | "activity";

export interface RecommendableFactor extends RankableFactor {
  id: string;
  activityType: string;
  category?: string | null;
  subcategory?: string | null;
  scope: number;
  scopeCategory?: string | null;
  unit: string;
  co2eFactor: number;
  source?: string | null;
  sourceYear?: string | null;
  gwpSource?: string | null;
}

export interface RecommendInput {
  scope: number;
  scopeCategory: string;
  description?: string;
  activityUnit?: string;
  location: ProjectLocation;
}

export interface ScoredFactor<T> {
  factor: T;
  score: number;
  match: LocationMatch;
  locationLabel: string;
  matchedTerms: string[];
  reasons: string[];
}

export interface Recommendation<T> {
  method: FactorMethod;
  methodLabel: string;
  recommended: ScoredFactor<T> | null;
  alternatives: ScoredFactor<T>[];
  confidence: "high" | "medium" | "low";
  guidance: string[];
  excludedForUnit: number;
}

const CURRENCY = /^(usd|gbp|eur|cad|aud|\$|£|€)$/i;
export const isCurrencyUnit = (u?: string) => !!u && (CURRENCY.test(u.trim()) || /^(usd|gbp|eur)\b/i.test(u.trim()));
const isSpendFactor = (f: { unit: string }) => /\/\s*(usd|gbp|eur)\b/i.test(f.unit);

const STOP = new Set(["the", "and", "for", "of", "to", "in", "on", "at", "a", "an", "with", "from", "by", "per", "all", "our", "use", "used", "total", "monthly", "annual", "year", "site", "sites", "office", "facility", "facilities", "q1", "q2", "q3", "q4", "fy", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]);
// Words that mean the same thing in different publishers' naming.
const SYNONYMS: Record<string, string> = {
  petrol: "gasoline", "motor gasoline": "gasoline", gas: "gas", autogas: "lpg",
  flight: "air", flights: "air", airfare: "air", aviation: "air", plane: "air",
  lorry: "truck", hgv: "truck", trucks: "truck", vans: "van", cars: "car",
  electric: "electricity", power: "electricity", grid: "electricity", kwh: "electricity",
  hotel: "accommodation", hotels: "accommodation", lodging: "accommodation",
  refrigerant: "refrigerant", refrigerants: "refrigerant", hvac: "refrigerant", "r-410a": "r410a", "r410a": "r410a",
  landfill: "landfill", landfilled: "landfill", recycling: "recycled", recycled: "recycled",
};
export function terms(text: string): string[] {
  const t = text.toLowerCase()
    .replace(/(home |domestic )?heating oil|furnace oil|kerosene heating/g, "fueloil distillate light")
    .replace(/\b(mixed|general|municipal|commercial) (waste|trash|garbage|refuse)\b|\btrash\b|\bgarbage\b|\brefuse\b/g, "msw mixed waste")
    .replace(/natural gas/g, "naturalgas").replace(/fuel oil/g, "fueloil").replace(/[^a-z0-9-]+/g, " ");
  const singular = (w: string) => /(s|x|ch|sh)es$/.test(w) && w.length > 4 ? w.slice(0, -2) : w.length > 3 && !/(ss|gas|us|is)$/.test(w) ? w.replace(/s$/, "") : w;
  return [...new Set(t.split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)).map((w) => SYNONYMS[w] ?? singular(w)))];
}

// DESNZ publishes fuel factors once ("Fuels: ..."), filed under stationary combustion, but a litre of
// diesel emits the same whether a boiler or a van burns it. Offer them for fuel-based vehicle entries.
const isFuelFactorForVehicles = (f: { scopeCategory?: string | null; subcategory?: string | null }, category: string) =>
  category === "mobile_combustion" && f.scopeCategory === "stationary_combustion" && /^Fuels:/.test(f.subcategory ?? "");

// Variants a general description should not land on unless it names them.
const FUEL_WORDS = new Set(["diesel", "gasoline", "naturalgas", "propane", "lpg", "cng", "lng", "fueloil", "kerosene", "coal", "hybrid", "electricity", "battery", "petrol", "biodiesel", "ethanol", "hydrogen"]);
const SPECIALISED = new Set(["aviation", "jet", "marine", "bunker", "residual", "aircraft", "biofuel", "bio", "biodiesel", "ethanol", "e85", "b100", "b20", "refrigerated", "electronic", "electronics"]);

// DESNZ files per-km car, bus and rail factors under business travel only; commuting by the same
// vehicle uses the same factor (GHG Protocol Scope 3 guidance, Category 7 distance-based method).
const isTravelFactorForCommuting = (f: { scopeCategory?: string | null; subcategory?: string | null }, category: string) =>
  category === "cat7_commuting" && f.scopeCategory === "cat6_business_travel" && /^Business travel- land/.test(f.subcategory ?? "");

const sameUnit = (a: string, b: string) => { try { return Math.abs(convertActivity(1, a, b) - 1) < 1e-12; } catch { return false; } };

const UNIT_LABEL = (u: string) => u.replace(/^kg\s*co2e?\s*\//i, "");

export function recommendFactors<T extends RecommendableFactor>(factors: T[], input: RecommendInput, limit = 5): Recommendation<T> {
  const unit = input.activityUnit?.trim() || "";
  const spend = isCurrencyUnit(unit);
  const electricity = input.scope === 2 && input.scopeCategory === "purchased_electricity";
  const method: FactorMethod = spend ? "spend" : electricity ? "location" : "activity";
  const methodLabel = spend ? "Spend-based" : electricity ? "Location-based (grid average)" : "Activity-based";
  const locationText = describeLocation(input.location) || "this project";

  let pool = factors.filter((f) => f.isActive !== false && f.gasCoverage !== "ch4_n2o");
  // Spend factors are offered under several Scope 3 categories; any USD factor can serve a currency entry.
  pool = spend ? pool.filter((f) => isSpendFactor(f) && (f.scopeCategory === input.scopeCategory || f.scopeCategory === "cat1_purchased_goods"))
               : pool.filter((f) => (f.scopeCategory === input.scopeCategory || isFuelFactorForVehicles(f, input.scopeCategory) || isTravelFactorForCommuting(f, input.scopeCategory)) && !isSpendFactor(f));
  const before = pool.length;
  if (unit && isKnownActivityUnit(unit) && !spend) pool = pool.filter((f) => activityUnitsCompatible(unit, f.unit));
  if (spend) pool = pool.filter((f) => !unit || activityUnitsCompatible(unit, f.unit));
  const excludedForUnit = before - pool.length;

  const want = terms(input.description ?? "");
  const spendPrefix = spend && input.description ? suggestForAccount(input.description).factorPrefix : undefined;

  const scored: ScoredFactor<T>[] = pool.map((factor) => {
    const loc = rankFactorForLocation(factor, input.location);
    const own = terms(factor.activityType);
    const have = new Set([...own, ...terms(`${factor.subcategory ?? ""} ${factor.category ?? ""}`)]);
    const matchedTerms = want.filter((w) => have.has(w));
    const textShare = want.length ? matchedTerms.length / want.length : 0;
    // What the factor is for outranks where it was published: a local factor for the wrong fuel is wrong.
    const precision = own.length ? own.filter((w) => want.includes(w)).length / own.length : 0;
    // Location barely matters for a GWP; consistency with the inventory's AR6 basis does.
    const fugitive = input.scopeCategory === "fugitive_emissions";
    // Any real match earns a flat bonus; extra matching words add less; location still separates
    // a US factor from a Canadian one for the same fuel.
    let score = (fugitive ? 0 : loc.score * 1.5) + (matchedTerms.length ? 150 : 0) + textShare * 60 + precision * 25;
    const rawWords = new Set(factor.activityType.toLowerCase().split(/[^a-z0-9]+/));
    const wantRaw = new Set((input.description ?? "").toLowerCase().split(/[^a-z0-9]+/));
    if (want.length && [...SPECIALISED].some((w) => rawWords.has(w) && !wantRaw.has(w))) score -= 60;
    // Well-to-tank rows cover only upstream fuel production: never the main factor outside Category 3.
    const wtt = /^WTT-/i.test(factor.subcategory ?? "") || /well-to-tank|\bwtt\b/i.test(factor.activityType);
    if (wtt && input.scopeCategory !== "cat3_fuel_energy" && !/wtt|well.to.tank|upstream/i.test(input.description ?? "")) score -= 400;
    // With no fuel named, prefer the publisher's average or unknown-fuel option.
    if (!want.some((w) => FUEL_WORDS.has(w))) {
      if (/\bunknown\b/i.test(factor.activityType)) score += 12;
      else if (/\baverage\b/i.test(factor.activityType)) score += 4;
      if ([...rawWords].some((w) => FUEL_WORDS.has(w) || ["cng", "lpg", "plug", "phev", "bev"].includes(w))) score -= 10;
    }
    if (fugitive && factor.gwpSource === "AR6") score += 40;
    const reasons: string[] = [];
    if (spendPrefix && factor.activityType.startsWith(spendPrefix)) { score += 120; reasons.push(`Matches the spend category for "${input.description}"`); }
    else if (matchedTerms.length) reasons.push(`Matches "${matchedTerms.join(", ")}" in your description`);
    if (fugitive) reasons.push(factor.gwpSource === "AR6" ? "IPCC AR6 GWP, the same basis as the rest of the inventory" : `GWP basis: ${factor.gwpSource}`);
    else reasons.push(loc.match === "subnational" ? `Published for ${loc.label || locationText}` : loc.match === "country" ? `National factor for ${loc.label || locationText}` : loc.match === "fallback" ? loc.label : `Proxy: published for ${factor.region || factor.country}, not ${locationText}`);
    if (isFuelFactorForVehicles(factor, input.scopeCategory)) reasons.push("Fuel-based factor: applies to any combustion of this fuel, vehicles included");
    if (unit && !sameUnit(unit, factor.unit)) reasons.push(`Your ${unit} convert to ${UNIT_LABEL(factor.unit)} automatically`);
    if (factor.gasCoverage === "co2") { score -= 5; reasons.push("CO2 only: CH4 and N2O are not included"); }
    if (!fugitive && factor.gwpSource && !/AR6|DESNZ|Ember|NIR/i.test(factor.gwpSource)) reasons.push(`Published with ${factor.gwpSource} GWPs (the publisher's basis; not recalculated)`);
    if (isTravelFactorForCommuting(factor, input.scopeCategory)) reasons.push("Same vehicle factor DESNZ publishes for business travel; it applies to commuting by that vehicle");
    if (wtt) reasons.push("Well-to-tank only: upstream fuel production, not the activity's own emissions");
    return { factor, score, match: loc.match, locationLabel: loc.label, matchedTerms, reasons };
  }).sort((a, b) => b.score - a.score || a.factor.activityType.localeCompare(b.factor.activityType));

  const top = scored[0] ?? null;
  const runner = scored[1];
  const tied = !!(top && runner && Math.abs(top.score - runner.score) < 1 && top.factor.activityType !== runner.factor.activityType);
  const confidence: Recommendation<T>["confidence"] = !top || tied ? "low"
    : spend && top.match === "proxy" ? "medium"
    : input.scopeCategory === "fugitive_emissions" ? (top.matchedTerms.length ? "high" : "low")
    : top.match === "fallback" ? "medium"
    : (["subnational", "country"].includes(top.match) || spend) && (want.length === 0 || top.matchedTerms.length > 0 || electricity || (spendPrefix && top.factor.activityType.startsWith(spendPrefix))) && (!runner || top.score - runner.score >= 5) ? "high"
    : top.match === "proxy" || (want.length > 0 && top.matchedTerms.length === 0 && !electricity) ? "low" : "medium";

  const guidance: string[] = [];
  if (spend) {
    guidance.push("Spend-based is the least precise method (data quality 4 to 5). Use it to size a category, then replace it.");
    guidance.push("These factors are US supply-chain averages in 2024 US dollars at purchaser prices. Convert other currencies at the period's average rate and adjust for inflation before entering.");
    guidance.push("Better: physical quantities (kWh, litres, km, tonnes) for activity-based factors, or the supplier's own emissions through Supplier data.");
  } else if (electricity) {
    guidance.push(`Location-based Scope 2 uses the grid average where the electricity is consumed: ${locationText}.`);
    guidance.push("Market-based Scope 2 is calculated from your contractual instruments (RECs, PPAs, green tariffs, your utility's supplier-specific rate) in the Disclosure center. Add your utility's published rate there as a supplier-specific instrument.");
    guidance.push("The library has no residual-mix factors, so electricity not covered by an instrument uses this location factor as a proxy in the market-based total, and the disclosure flags it.");
  } else {
    if (unit && !isKnownActivityUnit(unit)) guidance.push(`"${unit}" is not a unit Headwaters can convert. Use a standard unit (for example litres, US gallons, kWh, therms, km, miles, kg, tonnes).`);
    guidance.push("Activity-based factors with measured quantities are the strongest library option. Supplier- or site-specific factors beat them when you have them.");
  }
  if (tied) guidance.push(`Several factors fit equally well (${scored.filter((x) => Math.abs(x.score - top!.score) < 1).slice(0, 3).map((x) => x.factor.activityType).join("; ")}). Choose the one that matches what was actually used.`);
  if (top && spend && top.match === "proxy") guidance.push(`These are US economy factors; using them for ${locationText} is a proxy. Disclose it.`);
  if (top && /\bRF\b/.test(top.factor.activityType)) guidance.push("DESNZ publishes flight factors with and without radiative forcing (RF), the extra warming from non-CO2 effects at altitude. Pick one basis, use it for all flights, and state it in the report.");
  if (top?.match === "fallback") guidance.push("Ember intensities are lifecycle averages per kWh generated, so they include upstream emissions and run slightly higher than a Scope 2 combustion factor. Replace with your government's published grid factor when you have it.");
  if (top && input.scopeCategory === "mobile_combustion" && top.factor.gasCoverage === "co2" && top.factor.country === "US") guidance.push("US vehicle factors give CO2 per gallon; EPA publishes CH4 and N2O per mile by vehicle type (usually 1 to 3% more). Add a mileage entry with the matching CH4/N2O factor to be complete.");
  if (top?.match === "proxy" && input.scopeCategory !== "fugitive_emissions" && !spend) guidance.push(`No factor in the library is published for ${locationText} in this category; the best available is a proxy from ${top.factor.region || top.factor.country}. Disclose the proxy or add a local factor.`);
  if (!top) guidance.push(excludedForUnit ? `No factor in this category accepts "${unit}". Change the unit or the category.` : "No library factor fits this category. Add a custom factor with its source.");

  return { method, methodLabel, recommended: top, alternatives: scored.slice(1, limit), confidence, guidance, excludedForUnit };
}

import { activityUnitsCompatible, convertActivity } from "./activity-units";

/**
 * Scope 3 Category 3: fuel- and energy-related activities not in Scope 1 or 2.
 *
 *  3a  Upstream (well-to-tank) emissions of fuels burned in Scope 1:
 *      activity × DESNZ WTT factor for the same fuel.
 *  3b  Upstream emissions of purchased electricity generation (UK factor only).
 *  3c  Transmission and distribution losses:
 *      UK: kWh × DESNZ T&D factor (plus its WTT).
 *      Elsewhere: location-based electricity emissions × r / (1 − r), where r
 *      is the grid loss rate (default 5%, editable), flagged as an estimate.
 */
export interface Cat3Entry {
  id: string;
  scope: number;
  scopeCategory: string | null;
  description: string;
  activityData: number | null;
  activityUnit: string | null;
  totalCo2e: number | null; // kg
  factorActivityType?: string | null;
}
export interface Cat3Factor { id: string; category: string | null; subcategory: string | null; activityType: string; unit: string; co2eFactor: number; source?: string | null }

export interface Cat3Line {
  sourceEntryId: string;
  sourceDescription: string;
  part: "3a" | "3b" | "3c";
  description: string;
  factorId: string | null;
  factorLabel: string;
  activity: number;
  activityUnit: string;
  kg: number;
  method: string;
  estimated: boolean;
}
export interface Cat3Plan { lines: Cat3Line[]; skipped: Array<{ entryId: string; description: string; reason: string }>; totalKg: number }

const FUEL_RULES: Array<[RegExp, string[]]> = [
  [/\b(cng|compressed natural gas)\b/i, ["CNG"]],
  [/\b(lng|liquefied natural gas)\b/i, ["LNG"]],
  [/natural gas|\bgas (heating|boiler|utility)|\bmethane\b/i, ["Natural gas"]],
  [/\bpropane\b/i, ["Propane"]],
  [/\b(lpg|liquefied petroleum)\b/i, ["LPG"]],
  [/\bbutane\b/i, ["Butane"]],
  [/\b(jet fuel|jet a|aviation turbine|kerosene-type jet)\b/i, ["Aviation turbine fuel"]],
  [/\baviation (gasoline|spirit)|avgas\b/i, ["Aviation spirit"]],
  [/\bkerosene|burning oil|paraffin\b/i, ["Burning oil"]],
  [/\bdiesel|\bgas oil|red diesel|distillate|no\.? ?2 fuel|heating oil\b/i, ["@diesel"]],
  [/\b(residual fuel|fuel oil no\.? ?6|bunker|heavy fuel oil|fuel oil)\b/i, ["Fuel oil"]],
  [/\b(gasoline|petrol|motor gasoline)\b/i, ["@petrol"]],
  [/\bcoal|anthracite|bituminous\b/i, ["Coal (industrial)"]],
];

/** DESNZ WTT fuel name(s) for an entry, preferring blends in the UK and mineral fuels elsewhere. */
export function detectFuel(text: string, uk: boolean): string[] {
  const rule = FUEL_RULES.find(([re]) => re.test(text));
  if (!rule) return [];
  return rule[1].flatMap((n) => {
    if (n === "@diesel") return /heating oil|gas oil|distillate|no\.? ?2/i.test(text) && !/vehicle|fleet|truck|van|car/i.test(text) ? ["Gas oil"] : uk ? ["Diesel (average biofuel blend)", "Diesel (100% mineral diesel)"] : ["Diesel (100% mineral diesel)", "Diesel (average biofuel blend)"];
    if (n === "@petrol") return uk ? ["Petrol (average biofuel blend)", "Petrol (100% mineral petrol)"] : ["Petrol (100% mineral petrol)", "Petrol (average biofuel blend)"];
    return [n];
  });
}

const isUK = (country?: string | null) => ["gb", "uk", "united kingdom", "great britain", "england", "scotland", "wales", "northern ireland"].includes((country ?? "").trim().toLowerCase());
const COMBUSTION = new Set(["stationary_combustion", "mobile_combustion"]);
const ELECTRICITY = new Set(["purchased_electricity"]);
// Gross CV kWh is the ordinary bill kWh; try it before volume and mass.
const UNIT_PREFERENCE = ["kgCO2e/litres", "kgCO2e/kWh (Gross CV)", "kgCO2e/cubic metres", "kgCO2e/tonnes"];

export function planCat3(entries: Cat3Entry[], factors: Cat3Factor[], opts: { country?: string | null; lossRatePct?: number }): Cat3Plan {
  const uk = isUK(opts.country);
  const r = Math.min(Math.max((opts.lossRatePct ?? 5) / 100, 0), 0.3);
  const wtt = factors.filter((f) => (f.subcategory ?? "").startsWith("WTT- fuels"));
  const ukElec = {
    gen: factors.find((f) => (f.subcategory ?? "").includes("WTT- UK electricity (generation)")),
    tdWtt: factors.find((f) => (f.subcategory ?? "").includes("WTT- UK electricity (T&D)")),
    td: factors.find((f) => (f.subcategory ?? "").startsWith("Transmission and distribution") && /UK/.test(f.subcategory ?? "")),
  };
  const lines: Cat3Line[] = [];
  const skipped: Cat3Plan["skipped"] = [];

  for (const e of entries) {
    const qty = Number(e.activityData);
    const unit = e.activityUnit ?? "";
    if (e.scope === 1 && COMBUSTION.has(e.scopeCategory ?? "")) {
      const names = detectFuel(`${e.factorActivityType ?? ""} ${e.description}`, uk);
      if (!names.length) { skipped.push({ entryId: e.id, description: e.description, reason: "Fuel type not recognised from the description or factor." }); continue; }
      let match: { f: Cat3Factor; activity: number } | null = null;
      for (const name of names) {
        const candidates = wtt.filter((f) => f.activityType === name).sort((a, b) => UNIT_PREFERENCE.indexOf(a.unit) - UNIT_PREFERENCE.indexOf(b.unit));
        const f = candidates.find((c) => UNIT_PREFERENCE.includes(c.unit) && activityUnitsCompatible(unit, c.unit));
        if (f) { match = { f, activity: convertActivity(qty, unit, f.unit) }; break; }
      }
      if (!match || !Number.isFinite(qty) || qty <= 0) {
        skipped.push({ entryId: e.id, description: e.description, reason: `No well-to-tank factor for "${names[0]}" in a unit compatible with "${unit}". US gallons, litres, kWh, therms, m³ and tonnes work.` });
        continue;
      }
      const kg = match.activity * match.f.co2eFactor;
      lines.push({
        sourceEntryId: e.id, sourceDescription: e.description, part: "3a",
        description: `Upstream of ${match.f.activityType.toLowerCase()}: ${e.description}`,
        factorId: match.f.id, factorLabel: `DESNZ WTT ${match.f.activityType} (${match.f.unit})`,
        activity: match.activity, activityUnit: match.f.unit.replace(/^kgCO2e\//, ""), kg,
        method: `${round(match.activity)} ${match.f.unit.replace(/^kgCO2e\//, "")} × ${match.f.co2eFactor} ${match.f.unit}`, estimated: false,
      });
    } else if (e.scope === 2 && ELECTRICITY.has(e.scopeCategory ?? "")) {
      const kwh = activityUnitsCompatible(unit, "kWh") && Number.isFinite(qty) ? convertActivity(qty, unit, "kWh") : null;
      if (uk && kwh != null && ukElec.td) {
        for (const [part, f, label] of [["3b", ukElec.gen, "Upstream of electricity generation"], ["3c", ukElec.td, "Transmission and distribution losses"], ["3c", ukElec.tdWtt, "Upstream of T&D losses"]] as const) {
          if (!f) continue;
          lines.push({ sourceEntryId: e.id, sourceDescription: e.description, part, description: `${label}: ${e.description}`, factorId: f.id, factorLabel: `DESNZ ${f.subcategory}`, activity: kwh, activityUnit: "kWh", kg: kwh * f.co2eFactor, method: `${round(kwh)} kWh × ${f.co2eFactor} kgCO2e/kWh`, estimated: false });
        }
      } else {
        const loc = Number(e.totalCo2e ?? 0);
        if (!(loc > 0)) { skipped.push({ entryId: e.id, description: e.description, reason: "No location-based emissions to base grid losses on." }); continue; }
        const kg = loc * (r / (1 - r));
        lines.push({
          sourceEntryId: e.id, sourceDescription: e.description, part: "3c", description: `Transmission and distribution losses: ${e.description}`,
          factorId: null, factorLabel: `Grid loss rate ${(r * 100).toFixed(1)}%`, activity: kwh ?? 0, activityUnit: "kWh", kg,
          method: `${round(loc / 1000)} tCO2e location-based × ${(r * 100).toFixed(1)}% / (1 − ${(r * 100).toFixed(1)}%). Replace the loss rate with your grid's published figure (e.g. eGRID grid gross loss).`,
          estimated: true,
        });
      }
    }
  }
  return { lines, skipped, totalKg: lines.reduce((s, l) => s + l.kg, 0) };
}

const round = (n: number) => Math.round(n * 100) / 100;
export const CAT3_METHOD_PREFIX = "Auto Category 3";

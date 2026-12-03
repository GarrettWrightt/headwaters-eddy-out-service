import { convertActivity, countryUnitText, isUSCountry, preferredActivityUnit, activityUnitsCompatible } from "@shared/activity-units";
import type { GuidedQuestion } from "./guided-questions";
import type { Scope3Category } from "./scope3-categories";

export function scope3ForCountry(category: Scope3Category, country?: string | null): Scope3Category {
  const unit = preferredActivityUnit(category.unit, country);
  return {
    ...category, unit,
    defaultUnit: category.defaultUnit ? countryUnitText(category.defaultUnit, country) : unit,
    defaultFactor: category.defaultFactor == null ? undefined : category.defaultFactor * convertActivity(1, unit, category.unit),
    exampleAmount: category.exampleAmount ? countryUnitText(category.exampleAmount, country) : undefined,
    dataSourceHints: category.dataSourceHints.map(text => countryUnitText(text, country)),
    trackingMethods: category.trackingMethods.map(method => ({ ...method,
      description: countryUnitText(method.description, country),
      dataNeeded: method.dataNeeded.map(text => countryUnitText(text, country)),
    })),
  };
}

const searchTerms: Record<string, string> = {
  natural_gas: "natural gas", fleet_diesel: "diesel", fleet_petrol: "petrol,gasoline",
  refrigerant: "r134a,r-134a", air_travel: "air,flight",
};
export function questionForCountry(q: GuidedQuestion, country?: string | null): GuidedQuestion {
  const unit = isUSCountry(country) && q.key === "natural_gas" ? "US therms"
    : isUSCountry(country) && q.key === "district_heat" ? "MMBtu" : preferredActivityUnit(q.unit, country);
  let whereToFind = countryUnitText(q.whereToFind, country);
  // Do not imply a generic volume-to-energy conversion for natural gas.
  if (q.key === "natural_gas") whereToFind = isUSCountry(country)
    ? "Your gas utility bill: use the billed US therms for the reporting period. If only cubic feet are shown, obtain the supplier's documented heating-value conversion; do not treat a volume as energy."
    : "Your gas utility bill: use billed kWh for the reporting period. If the bill only gives a gas volume, use the supplier's documented heating value; there is no universal cubic-metre-to-kWh conversion.";
  if (isUSCountry(country) && q.key === "air_travel") whereToFind = "Your travel booking system, travel-agent report, or expense claims: multiply each flight's miles by the number of passengers and include return legs. For example, 100 miles × 2 passengers = 200 passenger-miles.";
  if (isUSCountry(country) && q.key === "district_heat") whereToFind = "Your district heating or steam supplier's invoice: use the purchased heat energy in MMBtu for the reporting period. Do not enter steam weight or gas volume as heat energy without the supplier's documented conversion.";
  return {
    ...q, unit,
    unitLabel: q.key === "natural_gas" && isUSCountry(country) ? "US therms of gas"
      : q.key === "district_heat" && isUSCountry(country) ? "MMBtu of heat/steam" : countryUnitText(q.unitLabel, country),
    helper: q.key === "natural_gas" && isUSCountry(country) ? "Use the US therms billed by your gas utility, not cubic feet." : countryUnitText(q.helper, country),
    whereToFind,
    defaultFactor: q.defaultFactor * convertActivity(1, unit, q.unit),
  };
}
export function factorSearchQuery(q: GuidedQuestion, country: string, projectId?: string): string {
  // With projectId the server reads the project's saved state/province and eGRID subregion too.
  return new URLSearchParams({
    category: q.scopeCategory, country, unit: q.unit,
    ...(projectId ? { projectId } : {}),
    ...(searchTerms[q.key] ? { activity: searchTerms[q.key] } : {}),
  }).toString();
}
export function factorSourceForQuestion(q: GuidedQuestion, original: GuidedQuestion): string {
  return `Headwaters guided estimate; ${original.defaultFactor} kgCO2e/${original.unit}${q.unit !== original.unit ? ` converted to ${q.defaultFactor} kgCO2e/${q.unit}` : ""}`;
}
export function prefillQuestionQuantity(q: GuidedQuestion, rows: Array<{ scopeCategory: string; activityData: number; activityUnit?: string; description?: string }>): string | null {
  // A category can contain both diesel and gasoline; never duplicate one
  // extracted fuel total into both inputs without an unambiguous description.
  const candidates = rows.filter(e => e.scopeCategory === q.scopeCategory && e.activityData > 0 &&
    e.activityUnit && activityUnitsCompatible(e.activityUnit, q.unit));
  const matching = candidates.filter(e => q.key === "fleet_diesel" ? /diesel/i.test(e.description || "")
    : q.key === "fleet_petrol" ? /petrol|gasoline/i.test(e.description || "") : true);
  if (!matching.length) return null;
  return String(matching.reduce((total, e) => total + convertActivity(e.activityData, e.activityUnit!, q.unit), 0));
}

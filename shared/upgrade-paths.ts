import { isCurrencyUnit } from "./factor-recommendation";

/**
 * Upgrade prompts: for each weak entry, the better data to collect and the
 * action that collects it. Spend-based entries move to activity data (kWh,
 * passenger-km, tonne-km, tonnes) or to the supplier's own emissions.
 */
export interface UpgradeEntry {
  id: string;
  scope: number;
  scopeCategory: string | null;
  description: string;
  activityUnit: string | null;
  totalCo2e: number | null; // kg
  dataQuality: string | null;
}

export interface UpgradePath {
  entryId: string;
  description: string;
  tco2e: number;
  from: string;
  to: string;
  action: "data_task" | "supplier_request";
  task?: { title: string; details: string; scopeCategory: string };
  supplierName?: string;
  why: string;
  priority: number; // higher first: tonnes on a weak basis × size of the step up
}

interface Rule { test: RegExp; to: string; title: string; details: string; scopeCategory?: string }

// Spend lines whose real driver is a physical quantity someone has on file.
const SPEND_TO_ACTIVITY: Rule[] = [
  { test: /electric|power|kwh|utilit/i, to: "Electricity in kWh", title: "Electricity bills (kWh)", details: "Monthly bills or the utility portal export showing kWh for each meter, for the full reporting period.", scopeCategory: "purchased_electricity" },
  { test: /natural gas|heating|gas bill|propane|heating oil|fuel oil/i, to: "Fuel in therms, kWh, litres or gallons", title: "Heating fuel bills (quantity)", details: "Bills or delivery tickets showing therms, kWh, litres or gallons, not just the amount paid.", scopeCategory: "stationary_combustion" },
  { test: /fuel|gasoline|petrol|diesel|fleet|mileage/i, to: "Fuel in litres or gallons, or vehicle miles", title: "Fleet fuel records", details: "Fuel card export or receipts with litres or gallons by fuel type; or odometer miles by vehicle.", scopeCategory: "mobile_combustion" },
  { test: /air|flight|airfare|airline/i, to: "Passenger-km by flight and class", title: "Flight list for the year", details: "Travel agency or expense report listing each flight's origin, destination and cabin class.", scopeCategory: "cat6_business_travel" },
  { test: /hotel|lodging|accommodation/i, to: "Room-nights by country", title: "Hotel nights by country", details: "Number of hotel nights per country from the travel agency or expense system.", scopeCategory: "cat6_business_travel" },
  { test: /rental car|car rental|taxi|uber|lyft|rail|train/i, to: "Distance travelled (km or miles)", title: "Ground travel distances", details: "Rental car mileage, rail journeys and taxi distances from receipts or the travel agency.", scopeCategory: "cat6_business_travel" },
  { test: /freight|shipping|courier|postage|haul|logistic/i, to: "Tonne-km by mode", title: "Shipment weights and distances", details: "Carrier reports with shipment weight, origin, destination and mode (road, rail, air, sea).", scopeCategory: "cat4_upstream_transport" },
  { test: /waste|trash|recycl|dumpster|disposal/i, to: "Tonnes by waste stream", title: "Waste hauler tonnage report", details: "Annual report from the hauler with tonnes by stream: landfill, recycling, compost, other.", scopeCategory: "cat5_waste" },
  { test: /rent|lease|office space|coworking/i, to: "Energy use of the leased space", title: "Landlord energy data for leased space", details: "kWh and heating fuel for your space (or the building total and your share of floor area) from the landlord.", scopeCategory: "cat8_upstream_leased" },
];

const SCORE_STEP = { spend: 4, estimated: 2 } as const;

export function upgradePaths(entries: UpgradeEntry[], opts: { openTaskTitles?: Set<string>; requestedEntryIds?: Set<string> } = {}): UpgradePath[] {
  const out: UpgradePath[] = [];
  for (const e of entries) {
    const t = (e.totalCo2e ?? 0) / 1000;
    if (t <= 0 || opts.requestedEntryIds?.has(e.id)) continue;
    const spend = isCurrencyUnit(e.activityUnit ?? "");
    if (spend) {
      const rule = SPEND_TO_ACTIVITY.find((r) => r.test.test(e.description));
      if (rule) {
        if (opts.openTaskTitles?.has(rule.title)) continue;
        out.push({
          entryId: e.id, description: e.description, tco2e: t, from: "Spend-based", to: rule.to, action: "data_task",
          task: { title: rule.title, details: `${rule.details} Replaces the spend estimate "${e.description}".`, scopeCategory: rule.scopeCategory ?? e.scopeCategory ?? "cat1_purchased_goods" },
          why: "Spend factors are economy-wide averages; the quantity behind the spend gives a factor for the actual activity.",
          priority: t * SCORE_STEP.spend,
        });
      } else if (e.scope === 3) {
        out.push({
          entryId: e.id, description: e.description, tco2e: t, from: "Spend-based", to: "Supplier-specific emissions", action: "supplier_request",
          supplierName: e.description.replace(/\s*\((spend-based|estimated)\)\s*$/i, "").slice(0, 120),
          why: "For goods and services the best data is the supplier's own emissions allocated to you.",
          priority: t * SCORE_STEP.spend,
        });
      }
      continue;
    }
    if ((e.dataQuality ?? "") === "estimated" && e.scope !== 3) {
      const title = `Measured data: ${e.description}`.slice(0, 200);
      if (opts.openTaskTitles?.has(title)) continue;
      out.push({
        entryId: e.id, description: e.description, tco2e: t, from: "Estimated quantity", to: "Measured quantity (meter, invoice, fuel record)", action: "data_task",
        task: { title, details: `The current figure is an estimate. Send the metered or invoiced ${e.activityUnit ?? "quantity"} for the reporting period.`, scopeCategory: e.scopeCategory ?? "stationary_combustion" },
        why: "Scope 1 and 2 estimates are the easiest to replace with records the organization already holds.",
        priority: t * SCORE_STEP.estimated,
      });
    }
  }
  return out.sort((a, b) => b.priority - a.priority);
}

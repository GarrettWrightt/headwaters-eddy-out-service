/**
 * Reduction planning: marginal abatement cost (MAC) curve and gap to target.
 *
 * Cost per tonne = (annualized capex − annual savings) / annual abatement,
 * where annualized capex = capex × CRF(r, n) and CRF = r(1+r)^n / ((1+r)^n − 1).
 * Negative cost means the action pays for itself.
 */
export const actionCategories = {
  efficiency: "Energy efficiency",
  renewable_electricity: "Renewable electricity",
  electrification: "Electrification",
  fuel_switch: "Fuel switch",
  refrigerants: "Refrigerant management",
  travel: "Travel and commuting",
  supply_chain: "Supply chain",
  waste: "Waste",
  other: "Other",
} as const;
export const actionStatuses = ["idea", "planned", "in_progress", "done"] as const;

export interface PlanAction {
  id: string;
  name: string;
  category: string;
  scope: number;
  abatementT: number;          // tCO2e per year once complete
  capex: number | null;
  annualSavings: number | null; // positive = saves money each year
  lifetimeYears: number | null;
  status: string;
}

export function capitalRecoveryFactor(rate: number, years: number): number {
  if (years <= 0) return 1;
  if (rate === 0) return 1 / years;
  const g = Math.pow(1 + rate, years);
  return (rate * g) / (g - 1);
}

export function costPerTonne(a: Pick<PlanAction, "abatementT" | "capex" | "annualSavings" | "lifetimeYears">, discountRate = 0.08): number | null {
  if (!(a.abatementT > 0)) return null;
  if (a.capex == null && a.annualSavings == null) return null;
  const annualCapex = (a.capex ?? 0) * capitalRecoveryFactor(discountRate, a.lifetimeYears ?? 10);
  return (annualCapex - (a.annualSavings ?? 0)) / a.abatementT;
}

export interface MaccBar { id: string; name: string; category: string; status: string; abatementT: number; costPerTonne: number; startT: number; annualCost: number }

/** Costed actions sorted cheapest first, with cumulative abatement for the x-axis. */
export function buildMacc(actions: PlanAction[], discountRate = 0.08): { bars: MaccBar[]; uncosted: PlanAction[] } {
  const costed = actions.map((a) => ({ a, c: costPerTonne(a, discountRate) }));
  const bars: MaccBar[] = [];
  let x = 0;
  for (const { a, c } of costed.filter((x) => x.c != null).sort((p, q) => p.c! - q.c!)) {
    bars.push({ id: a.id, name: a.name, category: a.category, status: a.status, abatementT: a.abatementT, costPerTonne: c!, startT: x, annualCost: c! * a.abatementT });
    x += a.abatementT;
  }
  return { bars, uncosted: costed.filter((x) => x.c == null).map((x) => x.a) };
}

export interface TargetGap {
  targetYear: string;
  targetT: number;
  currentT: number;
  requiredT: number;       // reduction still needed from current emissions
  plannedT: number;        // abatement from actions not yet done
  doneT: number;
  coverage: number | null; // plannedT / requiredT
  gapT: number;            // requiredT − plannedT (≤ 0 means covered)
}

/** How far the plan gets toward a target set as a % cut from a baseline (both in tCO2e). */
export function targetGap(target: { targetYear: string; baselineT: number; reductionPct: number }, currentT: number, actions: PlanAction[]): TargetGap {
  const targetT = target.baselineT * (1 - target.reductionPct / 100);
  const requiredT = Math.max(0, currentT - targetT);
  const plannedT = actions.filter((a) => a.status !== "done").reduce((s, a) => s + Math.max(0, a.abatementT), 0);
  const doneT = actions.filter((a) => a.status === "done").reduce((s, a) => s + Math.max(0, a.abatementT), 0);
  return { targetYear: target.targetYear, targetT, currentT, requiredT, plannedT, doneT, coverage: requiredT > 0 ? plannedT / requiredT : null, gapT: requiredT - plannedT };
}

export interface Suggestion { name: string; category: keyof typeof actionCategories; scope: number; abatementT: number; lifetimeYears: number; assumption: string }

/**
 * Starter actions sized from the inventory. Shares are conservative rules of
 * thumb for a first conversation; costs are left for the user to fill in.
 */
export function suggestActions(byCategoryT: Record<string, number>): Suggestion[] {
  const s: Suggestion[] = [];
  const t = (k: string) => byCategoryT[k] ?? 0;
  if (t("purchased_electricity") > 0) {
    s.push({ name: "Buy renewable electricity (PPA, green tariff or RECs)", category: "renewable_electricity", scope: 2, abatementT: t("purchased_electricity") * 0.9, lifetimeYears: 10, assumption: "Covers 90% of purchased electricity with qualifying instruments; lowers market-based Scope 2 only." });
    s.push({ name: "LED lighting and controls retrofit", category: "efficiency", scope: 2, abatementT: t("purchased_electricity") * 0.08, lifetimeYears: 12, assumption: "Lighting is roughly 20 to 40% of commercial electricity; LEDs and controls cut it by about a third, so 8% of electricity." });
  }
  if (t("stationary_combustion") > 0) {
    s.push({ name: "Heat pumps to replace gas heating", category: "electrification", scope: 1, abatementT: t("stationary_combustion") * 0.6, lifetimeYears: 15, assumption: "Electrifies 60% of fuel burned for heat; added grid electricity is not netted off, so subtract it once sized." });
    s.push({ name: "Boiler tune-up, insulation and heat recovery", category: "efficiency", scope: 1, abatementT: t("stationary_combustion") * 0.1, lifetimeYears: 10, assumption: "10% less fuel from controls, insulation and heat recovery." });
  }
  if (t("mobile_combustion") > 0) {
    s.push({ name: "Electrify the vehicle fleet", category: "electrification", scope: 1, abatementT: t("mobile_combustion") * 0.7, lifetimeYears: 8, assumption: "Replaces 70% of fuel use with EVs at end of vehicle life; charging electricity not netted off." });
  }
  if (t("fugitive_emissions") > 0) {
    s.push({ name: "Refrigerant leak detection and low-GWP replacement", category: "refrigerants", scope: 1, abatementT: t("fugitive_emissions") * 0.5, lifetimeYears: 10, assumption: "Halves refrigerant losses through leak checks and low-GWP equipment at replacement." });
  }
  if (t("cat6_business_travel") > 0) {
    s.push({ name: "Travel policy: rail for short trips, fewer long-haul flights", category: "travel", scope: 3, abatementT: t("cat6_business_travel") * 0.25, lifetimeYears: 5, assumption: "Cuts business travel emissions by a quarter." });
  }
  if (t("cat1_purchased_goods") > 0) {
    s.push({ name: "Engage top suppliers on their own targets", category: "supply_chain", scope: 3, abatementT: t("cat1_purchased_goods") * 0.1, lifetimeYears: 5, assumption: "10% from supplier reductions and lower-carbon alternatives; confirm with supplier-specific data." });
  }
  if (t("cat5_waste") > 0) {
    s.push({ name: "Divert waste from landfill (recycling and compost)", category: "waste", scope: 3, abatementT: t("cat5_waste") * 0.5, lifetimeYears: 5, assumption: "Halves landfilled waste." });
  }
  return s.filter((x) => x.abatementT >= 0.01).map((x) => ({ ...x, abatementT: Math.round(x.abatementT * 10) / 10 }));
}

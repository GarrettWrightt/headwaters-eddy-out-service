import type { EmissionEntry } from "@shared/schema";

export type FeasibilityTier = "Quick win" | "Moderate" | "Strategic";
export type EffortLevel = "Low" | "Medium" | "High";

export interface ReductionRecommendation {
  id: string;
  title: string;
  description: string;
  scope: 1 | 2 | 3;
  categoryKeys: string[];
  applicableKg: number;
  reductionPct: number;
  impactKg: number;
  impactPctOfTotal: number;
  feasibility: FeasibilityTier;
  effort: EffortLevel;
  timeframe: string;
  locationNote?: string;
}

export interface GridProfile {
  intensity: number;
  tier: "low" | "moderate" | "high";
  label: string;
  resolved: boolean;
}

export interface FeasibilityAssessment {
  grid: GridProfile;
  recommendations: ReductionRecommendation[];
  totalPotentialKg: number;
  totalPotentialPct: number;
  footprintKg: number;
  hasData: boolean;
}

const GRID_INTENSITY: { match: string[]; intensity: number; label: string }[] = [
  { match: ["united states", "usa", "us", "america"], intensity: 0.37, label: "United States" },
  { match: ["united kingdom", "uk", "england", "britain", "scotland", "wales"], intensity: 0.21, label: "United Kingdom" },
  { match: ["canada"], intensity: 0.12, label: "Canada" },
  { match: ["australia"], intensity: 0.66, label: "Australia" },
  { match: ["india"], intensity: 0.71, label: "India" },
  { match: ["china"], intensity: 0.55, label: "China" },
  { match: ["germany"], intensity: 0.35, label: "Germany" },
  { match: ["france"], intensity: 0.05, label: "France" },
  { match: ["norway"], intensity: 0.02, label: "Norway" },
  { match: ["sweden"], intensity: 0.03, label: "Sweden" },
  { match: ["spain"], intensity: 0.19, label: "Spain" },
  { match: ["italy"], intensity: 0.28, label: "Italy" },
  { match: ["netherlands"], intensity: 0.33, label: "Netherlands" },
  { match: ["ireland"], intensity: 0.29, label: "Ireland" },
  { match: ["japan"], intensity: 0.49, label: "Japan" },
  { match: ["brazil"], intensity: 0.1, label: "Brazil" },
  { match: ["south africa"], intensity: 0.91, label: "South Africa" },
  { match: ["poland"], intensity: 0.66, label: "Poland" },
  { match: ["mexico"], intensity: 0.42, label: "Mexico" },
  { match: ["new zealand"], intensity: 0.11, label: "New Zealand" },
];

const GLOBAL_AVG_INTENSITY = 0.45;

export function resolveGrid(location?: string | null): GridProfile {
  const loc = (location || "").trim().toLowerCase();
  const tokens = loc.split(/[^a-z0-9]+/).filter(Boolean);
  let intensity = GLOBAL_AVG_INTENSITY;
  let label = "Global average";
  let resolved = false;
  if (loc) {
    for (const row of GRID_INTENSITY) {
      // Multi-word aliases match as a phrase; single-word aliases must match a
      // whole token so short codes ("uk", "us") don't false-positive inside
      // longer words (e.g. "Ukraine" must not match "uk").
      if (row.match.some((m) => (m.includes(" ") ? loc.includes(m) : tokens.includes(m)))) {
        intensity = row.intensity;
        label = row.label;
        resolved = true;
        break;
      }
    }
  }
  const tier: GridProfile["tier"] = intensity < 0.15 ? "low" : intensity < 0.5 ? "moderate" : "high";
  return { intensity, tier, label, resolved };
}

// Effectiveness of electrifying onto the local grid: cleaner grids yield bigger net cuts.
function electrifyReduction(tier: GridProfile["tier"]): number {
  return tier === "low" ? 70 : tier === "moderate" ? 52 : 38;
}

interface LeverDef {
  id: string;
  title: string;
  description: string;
  scope: 1 | 2 | 3;
  categoryKeys: string[];
  reductionPct: (grid: GridProfile) => number;
  feasibility: FeasibilityTier;
  effort: EffortLevel;
  timeframe: string;
  locationNote?: (grid: GridProfile) => string | undefined;
}

function gridProcurementNote(grid: GridProfile): string {
  if (grid.tier === "high") {
    return `Your grid is carbon-intensive (~${grid.intensity.toFixed(2)} kgCO₂e/kWh in ${grid.label}), so switching to clean power delivers outsized savings.`;
  }
  if (grid.tier === "low") {
    return `Your grid is already low-carbon (~${grid.intensity.toFixed(2)} kgCO₂e/kWh in ${grid.label}), so on-paper savings are modest — but procurement locks them in.`;
  }
  return `Your grid sits near average (~${grid.intensity.toFixed(2)} kgCO₂e/kWh in ${grid.label}); renewable procurement is a reliable, near-term win.`;
}

function electrifyNote(grid: GridProfile): string {
  if (grid.tier === "high") {
    return `Local grid is carbon-intensive (~${grid.intensity.toFixed(2)} kgCO₂e/kWh), so pair electrification with clean-power procurement for the full benefit.`;
  }
  if (grid.tier === "low") {
    return `Local grid is clean (~${grid.intensity.toFixed(2)} kgCO₂e/kWh in ${grid.label}), so electrifying delivers close to its full potential.`;
  }
  return `Net savings scale with grid cleanliness (~${grid.intensity.toFixed(2)} kgCO₂e/kWh in ${grid.label}).`;
}

const LEVERS: LeverDef[] = [
  {
    id: "renewable-electricity",
    title: "Switch to renewable electricity",
    description:
      "Sign a renewable power purchase agreement (PPA) or buy certified renewable energy certificates to cut purchased-electricity emissions on a market basis.",
    scope: 2,
    categoryKeys: ["purchased_electricity", "purchased_heat_steam", "purchased_cooling"],
    reductionPct: () => 85,
    feasibility: "Quick win",
    effort: "Low",
    timeframe: "0–12 months",
    locationNote: gridProcurementNote,
  },
  {
    id: "onsite-solar",
    title: "Install on-site solar generation",
    description: "Generate your own electricity with rooftop or ground-mount solar to offset grid consumption and hedge energy costs.",
    scope: 2,
    categoryKeys: ["purchased_electricity"],
    reductionPct: () => 35,
    feasibility: "Strategic",
    effort: "High",
    timeframe: "1–3 years",
    locationNote: gridProcurementNote,
  },
  {
    id: "building-efficiency",
    title: "Improve building energy efficiency",
    description: "Upgrade insulation, lighting and controls, and tune HVAC schedules to cut the fuel burned for heating and hot water.",
    scope: 1,
    categoryKeys: ["stationary_combustion"],
    reductionPct: () => 20,
    feasibility: "Quick win",
    effort: "Low",
    timeframe: "0–12 months",
  },
  {
    id: "heat-pumps",
    title: "Electrify heating with heat pumps",
    description: "Replace gas or oil boilers with high-efficiency heat pumps as equipment reaches end of life.",
    scope: 1,
    categoryKeys: ["stationary_combustion"],
    reductionPct: (g) => electrifyReduction(g.tier),
    feasibility: "Strategic",
    effort: "High",
    timeframe: "2–4 years",
    locationNote: electrifyNote,
  },
  {
    id: "fleet-ev",
    title: "Transition fleet to electric vehicles",
    description: "Replace petrol and diesel vehicles with EVs as they reach end of life, starting with high-mileage routes.",
    scope: 1,
    categoryKeys: ["mobile_combustion"],
    reductionPct: (g) => electrifyReduction(g.tier),
    feasibility: "Strategic",
    effort: "High",
    timeframe: "2–5 years",
    locationNote: electrifyNote,
  },
  {
    id: "fleet-efficiency",
    title: "Optimize routing & driving",
    description: "Telematics, route planning, eco-driving training and right-sizing vehicles trim fuel use quickly and cheaply.",
    scope: 1,
    categoryKeys: ["mobile_combustion"],
    reductionPct: () => 12,
    feasibility: "Quick win",
    effort: "Low",
    timeframe: "0–12 months",
  },
  {
    id: "refrigerants",
    title: "Manage refrigerants & switch to low-GWP",
    description: "Tighten leak detection and maintenance, and move to low-GWP refrigerants when equipment is serviced or replaced.",
    scope: 1,
    categoryKeys: ["fugitive_emissions"],
    reductionPct: () => 50,
    feasibility: "Moderate",
    effort: "Medium",
    timeframe: "1–2 years",
  },
  {
    id: "business-travel",
    title: "Cut business travel emissions",
    description: "Default to virtual meetings, choose rail over short-haul flights, and set economy/direct routing in your travel policy.",
    scope: 3,
    categoryKeys: ["cat6_business_travel"],
    reductionPct: () => 30,
    feasibility: "Quick win",
    effort: "Low",
    timeframe: "0–12 months",
  },
  {
    id: "commuting",
    title: "Greener employee commuting",
    description: "Hybrid and remote work, transit subsidies, cycle schemes and workplace EV charging all reduce commuting emissions.",
    scope: 3,
    categoryKeys: ["cat7_commuting", "cat7_employee_commuting"],
    reductionPct: () => 25,
    feasibility: "Moderate",
    effort: "Medium",
    timeframe: "1–2 years",
  },
  {
    id: "waste",
    title: "Divert waste from landfill",
    description: "Recycling, composting and reuse programmes cut waste-related emissions and usually lower disposal costs too.",
    scope: 3,
    categoryKeys: ["cat5_waste"],
    reductionPct: () => 40,
    feasibility: "Quick win",
    effort: "Low",
    timeframe: "0–12 months",
  },
  {
    id: "suppliers",
    title: "Engage suppliers on low-carbon procurement",
    description: "Set supplier expectations, request product carbon data, and favour lower-carbon materials and vendors.",
    scope: 3,
    categoryKeys: ["cat1_purchased_goods", "cat2_capital_goods"],
    reductionPct: () => 15,
    feasibility: "Strategic",
    effort: "High",
    timeframe: "2–4 years",
  },
  {
    id: "logistics",
    title: "Optimize freight & logistics",
    description: "Consolidate shipments, shift from air and road to rail and sea where possible, and improve load factors.",
    scope: 3,
    categoryKeys: ["cat4_upstream_transport", "cat9_downstream_transport"],
    reductionPct: () => 20,
    feasibility: "Moderate",
    effort: "Medium",
    timeframe: "1–2 years",
  },
];

export function generateFeasibilityAssessment(
  entries: EmissionEntry[],
  location?: string | null,
): FeasibilityAssessment {
  const grid = resolveGrid(location);

  const byCategory = new Map<string, number>();
  let footprintKg = 0;
  for (const e of entries) {
    const kg = e.totalCo2e || 0;
    if (kg <= 0) continue;
    footprintKg += kg;
    const key = e.scopeCategory || "";
    byCategory.set(key, (byCategory.get(key) || 0) + kg);
  }

  const recommendations: ReductionRecommendation[] = [];
  for (const lever of LEVERS) {
    const applicableKg = lever.categoryKeys.reduce((sum, k) => sum + (byCategory.get(k) || 0), 0);
    if (applicableKg <= 0) continue;
    const reductionPct = lever.reductionPct(grid);
    const impactKg = applicableKg * (reductionPct / 100);
    recommendations.push({
      id: lever.id,
      title: lever.title,
      description: lever.description,
      scope: lever.scope,
      categoryKeys: lever.categoryKeys,
      applicableKg,
      reductionPct,
      impactKg,
      impactPctOfTotal: footprintKg > 0 ? (impactKg / footprintKg) * 100 : 0,
      feasibility: lever.feasibility,
      effort: lever.effort,
      timeframe: lever.timeframe,
      locationNote: lever.locationNote?.(grid),
    });
  }

  recommendations.sort((a, b) => b.impactKg - a.impactKg);

  // De-duplicated potential: for each category, take the single most effective lever.
  const bestPctPerCategory = new Map<string, number>();
  for (const lever of LEVERS) {
    const pct = lever.reductionPct(grid);
    for (const key of lever.categoryKeys) {
      if (!byCategory.has(key)) continue;
      bestPctPerCategory.set(key, Math.max(bestPctPerCategory.get(key) || 0, pct));
    }
  }
  let totalPotentialKg = 0;
  Array.from(byCategory.entries()).forEach(([key, kg]) => {
    const pct = bestPctPerCategory.get(key) || 0;
    totalPotentialKg += kg * (pct / 100);
  });
  totalPotentialKg = Math.min(totalPotentialKg, footprintKg);

  return {
    grid,
    recommendations,
    totalPotentialKg,
    totalPotentialPct: footprintKg > 0 ? (totalPotentialKg / footprintKg) * 100 : 0,
    footprintKg,
    hasData: recommendations.length > 0,
  };
}

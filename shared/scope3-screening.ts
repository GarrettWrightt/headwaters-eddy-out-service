/**
 * Scope 3 relevance screening (GHG Protocol Scope 3 Standard, chapter 6).
 *
 * A category is relevant when it meets any of the standard's criteria
 * (Table 6.1): size, influence, risk, stakeholders, outsourcing, sector
 * guidance. Industry hints suggest where to look first; the user decides.
 */
export const relevanceCriteria = {
  size: { label: "Size", help: "Contributes significantly to total expected Scope 3 emissions" },
  influence: { label: "Influence", help: "You could undertake or influence reductions" },
  risk: { label: "Risk", help: "Contributes to financial, regulatory, supply chain, product, litigation or reputational risk" },
  stakeholders: { label: "Stakeholders", help: "Deemed critical by customers, suppliers, investors or civil society" },
  outsourcing: { label: "Outsourcing", help: "Outsourced activities previously performed in-house, or typically in-house for peers" },
  sector: { label: "Sector guidance", help: "Identified as significant by sector-specific guidance" },
} as const;
export type Criterion = keyof typeof relevanceCriteria;

export type Industry =
  | "manufacturing" | "construction" | "retail" | "technology" | "professional_services" | "hospitality"
  | "transport" | "finance" | "real_estate" | "food_agriculture" | "energy" | "healthcare" | "other";

export const industryLabels: Record<Industry, string> = {
  manufacturing: "Manufacturing", construction: "Construction", retail: "Retail and consumer goods", technology: "Software and technology",
  professional_services: "Professional services", hospitality: "Hospitality", transport: "Transport and logistics", finance: "Financial services",
  real_estate: "Real estate", food_agriculture: "Food and agriculture", energy: "Energy and utilities", healthcare: "Healthcare", other: "Other",
};

/** Map a free-text industry (as typed on the client record) to a screening profile. */
export function classifyIndustry(text?: string | null): Industry {
  const t = (text ?? "").toLowerCase();
  const rules: Array<[Industry, RegExp]> = [
    ["finance", /bank|financ|invest|insur|asset manag|fund|capital|lending/],
    ["real_estate", /real estate|property|reit|landlord|propert/],
    ["hospitality", /hotel|hospitality|restaurant|lodging|resort|catering|leisure/],
    ["transport", /transport|logistic|freight|shipping|trucking|airline|aviation|fleet|courier/],
    ["food_agriculture", /food|beverage|agri|farm|bakery|dairy|brew|winery/],
    ["energy", /energy|utilit|oil|gas|power|electric|mining|renewable/],
    ["construction", /construct|building|contractor|engineering|infrastructure/],
    ["healthcare", /health|hospital|clinic|pharma|medical|biotech/],
    ["technology", /software|saas|tech|it services|digital|data|cloud|internet/],
    ["retail", /retail|e-?commerce|consumer|apparel|fashion|store|wholesale|distribution/],
    ["manufacturing", /manufactur|industrial|factory|chemical|plastics|metal|steel|automotive|machinery|electronics|packaging/],
    ["professional_services", /consult|legal|law|account|marketing|agency|design|architect|professional|services|nonprofit|education/],
  ];
  return rules.find(([, re]) => re.test(t))?.[0] ?? "other";
}

type Likelihood = "likely" | "possible" | "unlikely";
interface CategoryGuide {
  key: string;
  question: string;      // what to ask the client to decide relevance
  methods: string[];     // calculation methods, best first
  data: string;          // where the data usually lives
  likely: Industry[];
  unlikely?: Industry[];
  defaultLikelihood: Likelihood;
}

export const categoryGuides: CategoryGuide[] = [
  { key: "cat1_purchased_goods", question: "What goods and services do you buy, and from whom?", methods: ["Supplier-specific", "Average-data (kg of material)", "Spend-based"], data: "General ledger or accounts payable by supplier", likely: [], defaultLikelihood: "likely" },
  { key: "cat2_capital_goods", question: "Did you buy buildings, vehicles, machinery or IT equipment this year?", methods: ["Supplier-specific", "Spend-based on capital expenditure"], data: "Fixed asset register, capex schedule", likely: ["manufacturing", "construction", "energy", "transport", "real_estate", "healthcare", "hospitality"], defaultLikelihood: "possible" },
  { key: "cat3_fuel_energy", question: "Do you buy fuel or electricity? (Upstream extraction, refining and grid losses.)", methods: ["Average-data: well-to-tank and T&D loss factors on Scope 1 and 2 activity"], data: "The same activity data as Scope 1 and 2", likely: [], defaultLikelihood: "likely" },
  { key: "cat4_upstream_transport", question: "Do you pay for inbound freight or third-party warehousing?", methods: ["Distance-based (tonne-km)", "Spend-based"], data: "Freight invoices, carrier reports", likely: ["manufacturing", "retail", "food_agriculture", "construction", "healthcare", "energy"], defaultLikelihood: "possible" },
  { key: "cat5_waste", question: "What waste and wastewater do your operations produce?", methods: ["Waste-type-specific (tonnes by treatment)", "Average-data"], data: "Hauler reports, waste invoices", likely: ["manufacturing", "food_agriculture", "hospitality", "construction", "healthcare", "retail"], defaultLikelihood: "possible" },
  { key: "cat6_business_travel", question: "Do employees fly, rent cars or stay in hotels for work?", methods: ["Distance-based (passenger-km)", "Spend-based"], data: "Travel agency reports, expense system", likely: ["professional_services", "technology", "finance", "healthcare"], defaultLikelihood: "possible" },
  { key: "cat7_commuting", question: "How do employees get to work, and how many work from home?", methods: ["Employee survey (distance and mode)", "Average-data by headcount"], data: "HR headcount, commuting survey", likely: ["professional_services", "technology", "finance", "healthcare", "manufacturing"], defaultLikelihood: "possible" },
  { key: "cat8_upstream_leased", question: "Do you lease space or equipment whose energy is not already in your Scope 1 and 2?", methods: ["Asset-specific (metered energy)", "Average-data (floor area)"], data: "Lease schedule, landlord energy data", likely: ["professional_services", "technology", "retail", "finance"], defaultLikelihood: "possible" },
  { key: "cat9_downstream_transport", question: "Is your product shipped to customers in vehicles you do not pay for?", methods: ["Distance-based", "Average-data"], data: "Sales volumes by destination", likely: ["manufacturing", "retail", "food_agriculture", "energy"], unlikely: ["professional_services", "technology", "finance"], defaultLikelihood: "unlikely" },
  { key: "cat10_processing", question: "Do you sell intermediate products that others process further?", methods: ["Site-specific from customers", "Average-data per tonne"], data: "Sales by product, customer process data", likely: ["manufacturing", "food_agriculture", "energy"], unlikely: ["professional_services", "technology", "finance", "hospitality", "retail"], defaultLikelihood: "unlikely" },
  { key: "cat11_use_of_sold", question: "Do your products use energy or fuel, or release greenhouse gases, when used?", methods: ["Direct use-phase (lifetime energy per unit × units sold)"], data: "Units sold, product energy ratings", likely: ["manufacturing", "energy"], unlikely: ["professional_services", "finance", "hospitality", "healthcare"], defaultLikelihood: "unlikely" },
  { key: "cat12_end_of_life", question: "What happens to your products and packaging when customers throw them away?", methods: ["Waste-type-specific by material"], data: "Product and packaging weights, material mix", likely: ["manufacturing", "retail", "food_agriculture"], unlikely: ["professional_services", "technology", "finance"], defaultLikelihood: "unlikely" },
  { key: "cat13_downstream_leased", question: "Do you own assets that you lease to others?", methods: ["Asset-specific (tenant energy)", "Average-data (floor area)"], data: "Lease schedule, tenant utility data", likely: ["real_estate"], defaultLikelihood: "unlikely" },
  { key: "cat14_franchises", question: "Do you operate as a franchisor?", methods: ["Franchise-specific energy data", "Average-data per location"], data: "Franchisee reports", likely: [], defaultLikelihood: "unlikely" },
  { key: "cat15_investments", question: "Do you hold equity, debt or project finance investments?", methods: ["PCAF: investment-specific", "Average-data by sector and amount"], data: "Investment portfolio holdings", likely: ["finance"], defaultLikelihood: "unlikely" },
];

export interface CategoryScreen {
  key: string;
  likelihood: Likelihood;
  hint: string;
  question: string;
  methods: string[];
  data: string;
  recordedT: number;
  shareOfScope3: number;
}

export function screenCategories(industry: Industry, recordedByCategoryT: Record<string, number>): CategoryScreen[] {
  const total = Object.entries(recordedByCategoryT).filter(([k]) => k.startsWith("cat")).reduce((s, [, v]) => s + v, 0);
  return categoryGuides.map((g) => {
    const likelihood: Likelihood = g.likely.includes(industry) ? "likely" : g.unlikely?.includes(industry) ? "unlikely" : g.defaultLikelihood;
    const recordedT = recordedByCategoryT[g.key] ?? 0;
    const label = industryLabels[industry];
    const hint = recordedT > 0
      ? "Emissions are already recorded here, so the category is in your inventory."
      : likelihood === "likely"
        ? industry === "other" || !g.likely.includes(industry) ? "Relevant for most organizations." : `Usually relevant for ${label.toLowerCase()}.`
        : likelihood === "possible" ? "Often relevant; check with the client." : industry === "other" ? "Relevant only for some business models." : `Rarely relevant for ${label.toLowerCase()}, but confirm.`;
    return { key: g.key, likelihood: recordedT > 0 ? "likely" : likelihood, hint, question: g.question, methods: g.methods, data: g.data, recordedT, shareOfScope3: total > 0 ? recordedT / total : 0 };
  });
}

/** Status and audit-ready reason text for a screening answer, stored as a boundary decision. */
export function screeningDecision(criteria: Criterion[], method: string | null, note: string, excluded: boolean): { status: "applicable" | "not_relevant" | "excluded"; reason: string } {
  const met = criteria.map((c) => relevanceCriteria[c].label.toLowerCase());
  const extra = note.trim() ? ` ${note.trim()}` : "";
  if (met.length === 0) {
    return { status: "not_relevant", reason: `Screened: meets none of the GHG Protocol relevance criteria (size, influence, risk, stakeholders, outsourcing, sector guidance).${extra}` };
  }
  if (excluded) {
    return { status: "excluded", reason: `Screened as relevant (${met.join(", ")}) but excluded from this inventory.${extra || " Give the reason and a plan to include it."}` };
  }
  return { status: "applicable", reason: `Screened as relevant: ${met.join(", ")}.${method ? ` Planned method: ${method}.` : ""}${extra}` };
}

const EXCLUDED_DEFAULT_NOTE = "Give the reason and a plan to include it.";
const labelToCriterion = Object.fromEntries(
  (Object.keys(relevanceCriteria) as Criterion[]).map((c) => [relevanceCriteria[c].label.toLowerCase(), c]),
) as Record<string, Criterion>;

function criteriaFromLabels(csv: string): Criterion[] {
  return csv
    .split(",")
    .map((s) => labelToCriterion[s.trim().toLowerCase()])
    .filter((c): c is Criterion => Boolean(c));
}

export interface ParsedScreening {
  criteria: Criterion[];
  method: string | null;
  note: string;
  excluded: boolean;
}

/**
 * Inverse of screeningDecision: recover the exact inputs a saved reason was built
 * from, so reopening a screened category restores the ticked criteria, the chosen
 * method and the note. Matches the three generated formats exactly rather than
 * scanning for substrings, so a word inside a note never re-ticks a criterion and
 * a non-default method survives an edit. Returns empty inputs for any other text.
 */
export function parseScreeningReason(reason?: string | null): ParsedScreening {
  const empty: ParsedScreening = { criteria: [], method: null, note: "", excluded: false };
  if (!reason) return empty;
  const r = reason.trim();

  const ex = r.match(/^Screened as relevant \(([^)]*)\) but excluded from this inventory\.(.*)$/s);
  if (ex) {
    const note = ex[2].trim();
    return { criteria: criteriaFromLabels(ex[1]), method: null, note: note === EXCLUDED_DEFAULT_NOTE ? "" : note, excluded: true };
  }

  const app = r.match(/^Screened as relevant: ([^.]*)\.(?:\s*Planned method:\s*(.+?)\.)?\s*(.*)$/s);
  if (app) {
    return { criteria: criteriaFromLabels(app[1]), method: (app[2] ?? "").trim() || null, note: (app[3] ?? "").trim(), excluded: false };
  }

  const none = r.match(/^Screened: meets none of the GHG Protocol relevance criteria \([^)]*\)\.\s*(.*)$/s);
  if (none) {
    return { criteria: [], method: null, note: none[1].trim(), excluded: false };
  }

  return empty;
}

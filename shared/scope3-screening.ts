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
/** A short "which section does this go in?" case: a situation and its answer. */
export interface CategoryFaq { q: string; a: string }
interface CategoryGuide {
  key: string;
  plain: string;         // what this category is, in plain words
  example: string;       // a concrete, everyday example
  question: string;      // the yes/no question that decides relevance
  methods: string[];     // calculation methods, best first
  data: string;          // where the data usually lives
  likely: Industry[];
  unlikely?: Industry[];
  defaultLikelihood: Likelihood;
  faq?: CategoryFaq[];   // common edge cases, "which section?" answers
  decisionHelper?: string[]; // ordered "first yes wins" questions, for tricky categories
}

// Transport is the category pair people get wrong most, because the first
// question is not "which Scope 3 category" but "is this even Scope 3?". This
// ordered helper routes any moving-goods situation; the first yes wins. It is
// shared by the two transport cards (Cat 4 and Cat 9).
const TRANSPORT_HELPER = [
  "Do you run the vehicle and buy its fuel? Yes: Scope 1 mobile combustion (your own or a leased truck, same answer).",
  "Do you pay a carrier to haul the goods in their vehicle? Yes: Category 4 (goods coming to you, or sold products you ship out).",
  "Do your sold products travel onward with the customer paying the freight? Yes: Category 9.",
  "Do you lease the vehicle for the long term while someone else runs and fuels it? Yes: Category 8.",
];

export const categoryGuides: CategoryGuide[] = [
  { key: "cat1_purchased_goods", plain: "You count the emissions your suppliers create when they make the goods and services you buy to run the business. This covers things you can touch, like flour and packaging, and work you pay others to do, like accounting and cleaning.", example: "A bakery's flour and cake boxes, plus the accountant who files its taxes.", question: "Do you buy goods or services from other companies?", methods: ["Supplier-specific", "Average-data (kg of material)", "Spend-based"], data: "General ledger or accounts payable by supplier", likely: [], defaultLikelihood: "likely", faq: [
    { q: "A cleaning or accounting service you pay for", a: "Category 1. Services you hire out count as purchases, so they sit here." },
    { q: "A monthly software or SaaS subscription", a: "Category 1. A subscription is a service you buy each month." },
    { q: "Flour, ingredients, or other raw materials", a: "Category 1. Materials you turn into your product are goods you buy." },
    { q: "A new oven or delivery van bought this year", a: "Category 2, not here. You keep it for years and record it as an asset." },
    { q: "Rent on your shop or office", a: "Not Category 1. The power used there is Scope 2 when you pay it, or Category 8 when the landlord does." },
    { q: "Your electricity and gas bills", a: "Scope 2 for electricity, Scope 1 for gas you burn. Making that fuel is Category 3." },
  ] },
  { key: "cat2_capital_goods", plain: "You count the emissions from making the big items you buy and use for years, like a building or a machine. Your accountant records these as assets, and you count all their emissions in the year you buy them.", example: "A new delivery van, or a commercial oven the bakery installs this year.", question: "Did you buy any buildings, vehicles, machinery or equipment this year?", methods: ["Supplier-specific", "Spend-based on capital expenditure"], data: "Fixed asset register, capex schedule", likely: ["manufacturing", "construction", "energy", "transport", "real_estate", "healthcare", "hospitality"], defaultLikelihood: "possible", faq: [
    { q: "A new oven, machine, or building", a: "Category 2. Big items you use for years and record as assets belong here." },
    { q: "A laptop", a: "Category 1 or 2, and your accounting decides. An asset spread over years is Category 2; an everyday expense is Category 1." },
    { q: "Repairing or servicing a machine", a: "Category 1, not here. The machine is a Category 2 asset, but the repair is a service you buy." },
    { q: "The fuel or power the machine uses", a: "Scope 1 or Scope 2. Using a capital good is a direct or energy emission, not Category 2." },
  ] },
  { key: "cat3_fuel_energy", plain: "The emissions from producing and delivering the fuel and electricity you already count in Scope 1 and 2 — drilling, refining, and power lost in the grid on the way to you.", example: "Refining the diesel you burn, and the ~5% of grid power lost before it reaches your meter.", question: "Do you buy any fuel or electricity? (Almost everyone does.)", methods: ["Average-data: well-to-tank and T&D loss factors on Scope 1 and 2 activity"], data: "The same activity data as Scope 1 and 2", likely: [], defaultLikelihood: "likely" },
  { key: "cat4_upstream_transport", plain: "Transport you pay a carrier for, in vehicles you do not run yourself. This covers goods coming to you and your own sold products going out, when you pay the freight bill. It also covers warehouse space you rent.", example: "You pay a freight company to truck flour to your bakery, and to ship your boxed cakes to a shop.", question: "Do you pay to have goods shipped to you or out, or for outside warehousing?", methods: ["Distance-based (tonne-km)", "Spend-based"], data: "Freight invoices, carrier reports", likely: ["manufacturing", "retail", "food_agriculture", "construction", "healthcare", "energy"], defaultLikelihood: "possible", decisionHelper: TRANSPORT_HELPER, faq: [
    { q: "You own and drive a delivery van", a: "Scope 1, not here. You run it and buy its fuel, so it is a direct emission." },
    { q: "You lease a truck and your staff drive it", a: "Scope 1, not here. You operate it and buy the fuel, so leasing does not move it out." },
    { q: "You hire a freight carrier or 3PL to bring materials in", a: "Category 4. You pay a carrier that runs its own trucks." },
    { q: "You pay to ship finished products to a customer", a: "Category 4. You buy the freight, so outbound shipping stays here." },
  ] },
  { key: "cat5_waste", plain: "Dealing with the waste and wastewater your day-to-day operations throw out.", example: "The landfill or recycling of your rubbish, and trade-waste water down the drain.", question: "Does your operation produce waste or wastewater?", methods: ["Waste-type-specific (tonnes by treatment)", "Average-data"], data: "Hauler reports, waste invoices", likely: ["manufacturing", "food_agriculture", "hospitality", "construction", "healthcare", "retail"], defaultLikelihood: "possible" },
  { key: "cat6_business_travel", plain: "Employees travelling for work in vehicles you don't own — flights, trains, rental cars, and hotel stays.", example: "A sales trip with two flights and two hotel nights.", question: "Do employees travel for work (flights, trains, rental cars, hotels)?", methods: ["Distance-based (passenger-km)", "Spend-based"], data: "Travel agency reports, expense system", likely: ["professional_services", "technology", "finance", "healthcare"], defaultLikelihood: "possible" },
  { key: "cat7_commuting", plain: "Employees getting to and from work, including the energy they use working from home.", example: "Staff driving to the office, plus home-office power on remote days.", question: "Do you have employees who commute or work from home?", methods: ["Employee survey (distance and mode)", "Average-data by headcount"], data: "HR headcount, commuting survey", likely: ["professional_services", "technology", "finance", "healthcare", "manufacturing"], defaultLikelihood: "possible" },
  { key: "cat8_upstream_leased", plain: "Energy used in things you lease FROM others that isn't already counted in your Scope 1 or 2.", example: "A leased warehouse where the landlord pays the power bill.", question: "Do you lease space or equipment where someone else pays the energy bill?", methods: ["Asset-specific (metered energy)", "Average-data (floor area)"], data: "Lease schedule, landlord energy data", likely: ["professional_services", "technology", "retail", "finance"], defaultLikelihood: "possible", faq: [
    { q: "You lease a forklift and someone else maintains and fuels it", a: "Category 8. You lease it, but its energy sits outside your Scope 1 and 2." },
    { q: "You lease a truck your staff drive and fuel", a: "Scope 1, not here. You operate it, so the fuel is a direct emission." },
    { q: "A leased office where the landlord pays the power", a: "Category 8. The energy is used on your behalf but billed to the landlord." },
  ] },
  { key: "cat9_downstream_transport", plain: "Transport of your sold products after they leave you, when the customer or a distributor pays the freight, in vehicles you do not run. Who pays is the test. When you pay, it belongs in Category 4.", example: "A retailer sends its own truck to collect pallets from your dock and pays the fuel.", question: "Are your products shipped onward in vehicles you don't pay for?", methods: ["Distance-based", "Average-data"], data: "Sales volumes by destination", likely: ["manufacturing", "retail", "food_agriculture", "energy"], unlikely: ["professional_services", "technology", "finance"], defaultLikelihood: "unlikely", decisionHelper: TRANSPORT_HELPER, faq: [
    { q: "A customer sends their own truck to collect goods", a: "Category 9. The customer runs the truck and pays the fuel." },
    { q: "You pay to ship products to the customer", a: "Category 4, not here. When you pay the freight, it is upstream transport." },
    { q: "A distributor moves your sold goods at their own cost", a: "Category 9. Your product travels onward and someone else pays." },
  ] },
  { key: "cat10_processing", plain: "Further processing of your products by other companies before they reach the final buyer.", example: "You sell raw dough; a partner bakes and packages it for sale.", question: "Do you sell half-finished products that others process further?", methods: ["Site-specific from customers", "Average-data per tonne"], data: "Sales by product, customer process data", likely: ["manufacturing", "food_agriculture", "energy"], unlikely: ["professional_services", "technology", "finance", "hospitality", "retail"], defaultLikelihood: "unlikely" },
  { key: "cat11_use_of_sold", plain: "The emissions when your customers USE what you sold them — energy or fuel it burns, or gases it releases.", example: "A fridge you sold drawing electricity for ten years.", question: "Do your products use energy or fuel, or release gases, when used?", methods: ["Direct use-phase (lifetime energy per unit × units sold)"], data: "Units sold, product energy ratings", likely: ["manufacturing", "energy"], unlikely: ["professional_services", "finance", "hospitality", "healthcare"], defaultLikelihood: "unlikely" },
  { key: "cat12_end_of_life", plain: "What happens to your products and their packaging once customers are done and throw them away.", example: "Your packaging going to landfill after the customer unwraps it.", question: "Do your products or packaging get thrown away after use?", methods: ["Waste-type-specific by material"], data: "Product and packaging weights, material mix", likely: ["manufacturing", "retail", "food_agriculture"], unlikely: ["professional_services", "technology", "finance"], defaultLikelihood: "unlikely" },
  { key: "cat13_downstream_leased", plain: "Energy used in assets you OWN and lease out to other people.", example: "You own a building and rent floors to tenants who use the power.", question: "Do you own property or equipment that you lease out to others?", methods: ["Asset-specific (tenant energy)", "Average-data (floor area)"], data: "Lease schedule, tenant utility data", likely: ["real_estate"], defaultLikelihood: "unlikely" },
  { key: "cat14_franchises", plain: "Emissions from franchises running under your brand, if you are the franchisor.", example: "Fifty franchised cafés operating under your name.", question: "Do you run a franchise that others operate under your brand?", methods: ["Franchise-specific energy data", "Average-data per location"], data: "Franchisee reports", likely: [], defaultLikelihood: "unlikely" },
  { key: "cat15_investments", plain: "Emissions tied to your investments — equity you hold, loans you make, or projects you finance.", example: "A bank's loan book, or an investor's equity stakes.", question: "Do you hold investments, make loans, or finance projects?", methods: ["PCAF: investment-specific", "Average-data by sector and amount"], data: "Investment portfolio holdings", likely: ["finance"], defaultLikelihood: "unlikely" },
];

export interface CategoryScreen {
  key: string;
  likelihood: Likelihood;
  hint: string;
  plain: string;
  example: string;
  question: string;
  methods: string[];
  data: string;
  recordedT: number;
  shareOfScope3: number;
  faq?: CategoryFaq[];
  decisionHelper?: string[];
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
    return { key: g.key, likelihood: recordedT > 0 ? "likely" : likelihood, hint, plain: g.plain, example: g.example, question: g.question, methods: g.methods, data: g.data, recordedT, shareOfScope3: total > 0 ? recordedT / total : 0, faq: g.faq, decisionHelper: g.decisionHelper };
  });
}

/**
 * Status and audit-ready reason text for a screening answer, stored as a boundary decision.
 *
 * `relevant` is the person's plain yes/no answer ("does this apply to us?"). It
 * defaults to "yes if they ticked any criteria" so older callers keep working,
 * but the UI now sets it explicitly: someone can say a category applies without
 * yet ticking a GHG Protocol criterion, and we still record it as applicable
 * with an honest reason rather than silently marking it not relevant.
 */
export function screeningDecision(
  criteria: Criterion[], method: string | null, note: string, excluded: boolean,
  relevant: boolean = criteria.length > 0,
): { status: "applicable" | "not_relevant" | "excluded"; reason: string } {
  const met = criteria.map((c) => relevanceCriteria[c].label.toLowerCase());
  const extra = note.trim() ? ` ${note.trim()}` : "";
  if (!relevant) {
    return { status: "not_relevant", reason: `Screened: does not apply to this organization.${extra}` };
  }
  if (excluded) {
    const why = met.length ? ` (${met.join(", ")})` : "";
    return { status: "excluded", reason: `Screened as relevant${why} but excluded from this inventory.${extra || " Give the reason and a plan to include it."}` };
  }
  if (met.length === 0) {
    return { status: "applicable", reason: `Screened as relevant.${method ? ` Planned method: ${method}.` : ""}${extra}` };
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

  // Excluded, with or without a criteria list in parentheses.
  const ex = r.match(/^Screened as relevant(?: \(([^)]*)\))? but excluded from this inventory\.(.*)$/s);
  if (ex) {
    const note = ex[2].trim();
    return { criteria: criteriaFromLabels(ex[1] ?? ""), method: null, note: note === EXCLUDED_DEFAULT_NOTE ? "" : note, excluded: true };
  }

  // Applicable with a criteria list: "Screened as relevant: size, influence. ..."
  const app = r.match(/^Screened as relevant: ([^.]*)\.(?:\s*Planned method:\s*(.+?)\.)?\s*(.*)$/s);
  if (app) {
    return { criteria: criteriaFromLabels(app[1]), method: (app[2] ?? "").trim() || null, note: (app[3] ?? "").trim(), excluded: false };
  }

  // Applicable with no criteria (plain "yes, it applies"): "Screened as relevant. ..."
  const appPlain = r.match(/^Screened as relevant\.(?:\s*Planned method:\s*(.+?)\.)?\s*(.*)$/s);
  if (appPlain) {
    return { criteria: [], method: (appPlain[1] ?? "").trim() || null, note: (appPlain[2] ?? "").trim(), excluded: false };
  }

  // Not relevant (new plain wording).
  const noneNew = r.match(/^Screened: does not apply to this organization\.\s*(.*)$/s);
  if (noneNew) {
    return { criteria: [], method: null, note: noneNew[1].trim(), excluded: false };
  }

  // Not relevant (legacy wording, for answers saved before the rewrite).
  const none = r.match(/^Screened: meets none of the GHG Protocol relevance criteria \([^)]*\)\.\s*(.*)$/s);
  if (none) {
    return { criteria: [], method: null, note: none[1].trim(), excluded: false };
  }

  return empty;
}

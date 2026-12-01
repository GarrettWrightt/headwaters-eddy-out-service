/**
 * Accounting (general ledger) import: group spend by account and suggest how
 * each account should be treated, with the reason shown to the user.
 *
 * Suggestions are rules on the account name first, then on line descriptions
 * and vendors. Every suggestion is reviewable; nothing is created until the
 * user confirms. Spend factors come from the library's US supply-chain
 * factors (kgCO2e per 2024 USD, purchaser price).
 */
export type SpendAction = "spend" | "activity" | "exclude" | "review";

export interface SpendSuggestion {
  action: SpendAction;
  /** Start of the library factor's activity name, e.g. "Software Publishers". */
  factorPrefix?: string;
  scope: 1 | 2 | 3;
  scopeCategory: string;
  ruleId: string;
  reason: string;
}

interface Rule {
  id: string;
  test: RegExp;
  action: SpendAction;
  factorPrefix?: string;
  scope?: 1 | 2 | 3;
  scopeCategory?: string;
  reason: string;
}

const C1 = "cat1_purchased_goods";
// Order matters: the first matching rule wins.
const RULES: Rule[] = [
  // Not purchases of goods or services
  { id: "payroll", test: /\b(payroll|wages?|salar(y|ies)|bonus(es)?|401\s?k|pension|retirement plan|commissions? paid|officer comp)/i, action: "exclude", reason: "Payroll and compensation are not purchased goods or services." },
  { id: "tax", test: /\b(tax(es)?|irs|vat|gst)\b/i, action: "exclude", reason: "Taxes are transfers to government, not purchases." },
  { id: "finance-noncash", test: /\b(depreciation|amortization|interest (expense|paid)|loan|principal|bad debt|write[- ]?off|owner'?s? (draw|equity|distribution)|dividends?|transfers?|opening balance|suspense)\b/i, action: "exclude", reason: "Financing and non-cash entries are not purchases." },
  { id: "donations", test: /\b(donations?|charit(y|able)|contributions?)\b/i, action: "exclude", reason: "Donations are not purchases of goods or services." },
  // Better measured as activity data
  { id: "electricity", test: /\b(electric(ity)?|power bill|utility electric|kwh)\b/i, action: "activity", scope: 2, scopeCategory: "purchased_electricity", reason: "Electricity is Scope 2. Enter kWh from the bills instead of dollars for an accurate, location-matched figure." },
  { id: "natural-gas", test: /\b(natural gas|gas utility|heating (oil|fuel)|propane)\b/i, action: "activity", scope: 1, scopeCategory: "stationary_combustion", reason: "Heating fuel is Scope 1. Enter therms, gallons or kWh from the bills instead of dollars." },
  { id: "vehicle-fuel", test: /\b(fuel|gasoline|diesel|petrol|gas station|auto gas|vehicle gas|mileage reimb)/i, action: "activity", scope: 1, scopeCategory: "mobile_combustion", reason: "Fuel for company vehicles is Scope 1 (reimbursed personal-car mileage is Scope 3 business travel). Enter gallons or miles instead of dollars." },
  // Business travel (Scope 3, category 6)
  { id: "air", test: /\b(air ?fare|airlines?|flights?|air travel)\b/i, action: "spend", factorPrefix: "Scheduled Passenger Air Transportation", scope: 3, scopeCategory: "cat6_business_travel", reason: "Air travel is business travel (category 6). Passenger-miles give a better estimate than spend when available." },
  { id: "hotel", test: /\b(hotels?|lodging|accommodations?|airbnb)\b/i, action: "spend", factorPrefix: "All Other Traveler Accommodation", scope: 3, scopeCategory: "cat6_business_travel", reason: "Hotel stays are business travel (category 6). Room-nights give a better estimate when available." },
  { id: "car-rental", test: /\b(car rental|rental cars?|vehicle rental)\b/i, action: "spend", factorPrefix: "Passenger Car Rental", scope: 3, scopeCategory: "cat6_business_travel", reason: "Rental cars are business travel (category 6)." },
  { id: "ground", test: /\b(taxi|uber|lyft|rideshare|ride share|transit|train|amtrak|parking)\b/i, action: "spend", factorPrefix: "Taxi Service", scope: 3, scopeCategory: "cat6_business_travel", reason: "Ground transport is business travel (category 6)." },
  { id: "travel-mixed", test: /\btravel\b/i, action: "review", factorPrefix: "Scheduled Passenger Air Transportation", scope: 3, scopeCategory: "cat6_business_travel", reason: "General travel usually mixes flights, hotels and meals. Split it by type if you can; the suggestion assumes mostly air travel." },
  // Shipping (Scope 3, category 4)
  { id: "postage", test: /\b(postage|usps|stamps?|mail(ing)?)\b/i, action: "spend", factorPrefix: "Postal Service", scope: 3, scopeCategory: "cat4_upstream_transport", reason: "Postage is upstream transportation (category 4)." },
  { id: "courier", test: /\b(courier|fedex|ups\b|dhl|express delivery|shipping)\b/i, action: "spend", factorPrefix: "Couriers and Express Delivery Services", scope: 3, scopeCategory: "cat4_upstream_transport", reason: "Paid shipping is upstream transportation (category 4)." },
  { id: "freight", test: /\b(freight|trucking|haul(ing)?|logistics|3pl)\b/i, action: "spend", factorPrefix: "General Freight Trucking, Long-Distance, Truckload", scope: 3, scopeCategory: "cat4_upstream_transport", reason: "Freight you pay for is upstream transportation (category 4)." },
  // Waste (category 5)
  { id: "waste", test: /\b(waste|trash|garbage|recycling|dumpster|disposal)\b/i, action: "spend", factorPrefix: "Solid Waste Collection", scope: 3, scopeCategory: "cat5_waste", reason: "Waste hauling is waste generated in operations (category 5). Tonnage from the hauler gives a better estimate." },
  // Leased space (category 8)
  { id: "rent", test: /\b(rent|lease|office space|coworking|co-working)\b/i, action: "spend", factorPrefix: "Lessors of Nonresidential Buildings", scope: 3, scopeCategory: "cat8_upstream_leased", reason: "Rent for space is an upstream leased asset (category 8). If you pay the space's electricity or heating, record those as Scope 1 and 2 activity instead." },
  // Purchased goods and services (category 1)
  { id: "software", test: /\b(software|saas|subscriptions?|licen[cs]es?|apps?)\b/i, action: "spend", factorPrefix: "Software Publishers", reason: "Software and subscriptions are purchased services (category 1)." },
  { id: "hosting", test: /\b(hosting|cloud|aws|azure|google cloud|gcp|server|data cent(er|re))\b/i, action: "spend", factorPrefix: "Data Processing, Hosting, and Related Services", reason: "Cloud and hosting are purchased services (category 1)." },
  { id: "mobile", test: /\b(cell(ular)?|mobile phones?|wireless|phone)\b/i, action: "spend", factorPrefix: "Wireless Telecommunications Carriers", reason: "Phone service is a purchased service (category 1)." },
  { id: "telecom", test: /\b(internet|telecom|broadband|isp)\b/i, action: "spend", factorPrefix: "Wired Telecommunications Carriers", reason: "Internet service is a purchased service (category 1)." },
  { id: "computers", test: /\b(computers?|laptops?|hardware|it equipment|monitors?)\b/i, action: "spend", factorPrefix: "Electronic Computer Manufacturing", scopeCategory: "cat2_capital_goods", reason: "Computers are usually capital goods (category 2); use category 1 if they are expensed as supplies." },
  { id: "furniture", test: /\b(furniture|desks?|chairs?)\b/i, action: "spend", factorPrefix: "Office Furniture (except Wood) Manufacturing", scopeCategory: "cat2_capital_goods", reason: "Furniture is usually a capital good (category 2)." },
  { id: "office", test: /\b(office supplies|office expense|stationery|supplies)\b/i, action: "spend", factorPrefix: "Office Supplies (except Paper) Manufacturing", reason: "Office supplies are purchased goods (category 1)." },
  { id: "printing", test: /\b(printing|print shop|copies)\b/i, action: "spend", factorPrefix: "Commercial Printing (except Screen and Books)", reason: "Printing is a purchased service (category 1)." },
  { id: "advertising", test: /\b(advertis\w*|marketing|ads|promotion(al)?|sponsorship|seo)\b/i, action: "spend", factorPrefix: "Advertising Agencies", reason: "Advertising and marketing are purchased services (category 1)." },
  { id: "legal", test: /\b(legal|attorney|lawyers?|law firm)\b/i, action: "spend", factorPrefix: "Offices of Lawyers", reason: "Legal fees are purchased services (category 1)." },
  { id: "accounting", test: /\b(accounting|bookkeeping|cpa|audit|payroll service)\b/i, action: "spend", factorPrefix: "Offices of Certified Public Accountants", reason: "Accounting fees are purchased services (category 1)." },
  { id: "consulting", test: /\b(consult\w*|professional (fees|services)|contract(or|ors) (labor|fees)|outside services)\b/i, action: "spend", factorPrefix: "Administrative Management and General Management Consulting Services", reason: "Professional services are purchased services (category 1)." },
  { id: "staffing", test: /\b(staffing|temp(orary)? (labor|help|staff)|recruit\w*)\b/i, action: "spend", factorPrefix: "Employment Placement Agencies", reason: "Staffing agencies are purchased services (category 1)." },
  { id: "training", test: /\b(training|education|conferences?|seminars?|courses?|webinars?)\b/i, action: "spend", factorPrefix: "Professional and Management Development Training", reason: "Training and conferences are purchased services (category 1)." },
  { id: "insurance", test: /\binsurance\b/i, action: "spend", factorPrefix: "Direct Property and Casualty Insurance Carriers", reason: "Insurance premiums are purchased services (category 1)." },
  { id: "bank", test: /\b(bank (fees|charges|service)|merchant fees|credit card fees|processing fees|stripe|paypal|square fees)\b/i, action: "spend", factorPrefix: "Commercial Banking", reason: "Bank and payment fees are purchased financial services (category 1)." },
  { id: "vehicle-repair", test: /\b(auto(motive)? repair|vehicle (repair|maintenance)|car repair)\b/i, action: "spend", factorPrefix: "General Automotive Repair", reason: "Vehicle repair is a purchased service (category 1)." },
  { id: "repairs", test: /\b(repairs?|maintenance)\b/i, action: "spend", factorPrefix: "Commercial and Industrial Machinery and Equipment (except Automotive and Electronic) Repair and Maintenance", reason: "Repairs and maintenance are purchased services (category 1)." },
  { id: "cleaning", test: /\b(cleaning|janitorial|custodial)\b/i, action: "spend", factorPrefix: "Janitorial Services", reason: "Cleaning is a purchased service (category 1)." },
  { id: "security", test: /\b(security|alarm monitoring)\b/i, action: "spend", factorPrefix: "Security Guards and Patrol Services", reason: "Security services are purchased services (category 1)." },
  { id: "water", test: /\b(water|sewer)\b/i, action: "spend", factorPrefix: "Water Supply and Irrigation Systems", reason: "Water and sewer service are purchased services (category 1)." },
  { id: "equipment-rental", test: /\b(equipment rental|copier lease|machine rental)\b/i, action: "spend", factorPrefix: "Office Machinery and Equipment Rental and Leasing", reason: "Equipment rental is a purchased service (category 1)." },
  { id: "meals", test: /\b(meals?|restaurants?|dining|catering|entertainment|food|groceries|coffee|snacks)\b/i, action: "spend", factorPrefix: "Full-Service Restaurants", reason: "Meals and catering are purchased services (category 1)." },
  { id: "packaging", test: /\b(packaging|boxes|cartons|labels)\b/i, action: "spend", factorPrefix: "Other Paperboard Container Manufacturing", reason: "Packaging is a purchased good (category 1)." },
  { id: "uniforms", test: /\b(uniforms?|clothing|apparel|workwear)\b/i, action: "spend", factorPrefix: "Family Clothing Stores", reason: "Clothing is a purchased good (category 1)." },
  { id: "cogs", test: /\b(cost of (goods|sales)|cogs|inventory|materials|merchandise|purchases)\b/i, action: "review", reason: "Goods for resale or production need a factor for what was bought. Pick the closest industry factor." },
];

const DEFAULT: SpendSuggestion = { action: "review", scope: 3, scopeCategory: C1, ruleId: "none", reason: "No rule matched this account. Pick a factor or skip it." };

export function suggestForAccount(account: string, descriptions: string[] = [], vendors: string[] = []): SpendSuggestion {
  const tryText = (text: string) => {
    const rule = RULES.find((r) => r.test.test(text));
    return rule ? {
      action: rule.action,
      factorPrefix: rule.factorPrefix,
      scope: (rule.scope ?? 3) as 1 | 2 | 3,
      scopeCategory: rule.scopeCategory ?? C1,
      ruleId: rule.id,
      reason: rule.reason,
    } : null;
  };
  // The account name decides first; descriptions and vendors fill in for vague accounts.
  const fromAccount = tryText(account);
  if (fromAccount) return { ...fromAccount, reason: `Account "${account}": ${fromAccount.reason}` };
  const sample = [...descriptions.slice(0, 20), ...vendors.slice(0, 20)].join(" | ");
  const fromLines = sample ? tryText(sample) : null;
  if (fromLines) return { ...fromLines, reason: `Based on line descriptions and vendors: ${fromLines.reason}` };
  return DEFAULT;
}

// ── Parsing ────────────────────────────────────────────────────────────────

/** "$1,234.56", "(123.45)", "-12", "1 234,5" → number; null when blank or unparseable. */
export function parseAmount(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  let s = String(raw ?? "").trim();
  if (!s) return null;
  const negative = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s) || /\bCR\b/i.test(s);
  s = s.replace(/[()\s$€£]|CR|DR/gi, "").replace(/-/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", "."); // 1.234,56
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}

export interface LedgerColumns { account?: string; description?: string; vendor?: string; amount?: string; debit?: string; credit?: string; date?: string }

const COLUMN_HINTS: Record<keyof LedgerColumns, RegExp> = {
  account: /^(account( name)?|gl account|category|expense account|split|account title|ledger account)$/i,
  description: /^(description|memo|memo\/description|details|narrative|line description|reference)$/i,
  vendor: /^(vendor|payee|name|contact|supplier|merchant)$/i,
  amount: /^(amount|net|total|value|amount \(usd\)|net amount)$/i,
  debit: /^(debit|debits|dr|debit amount)$/i,
  credit: /^(credit|credits|cr|credit amount)$/i,
  date: /^(date|transaction date|txn date|posted date|posting date)$/i,
};

export function detectColumns(headers: string[]): LedgerColumns {
  const out: LedgerColumns = {};
  for (const key of Object.keys(COLUMN_HINTS) as Array<keyof LedgerColumns>) {
    const match = headers.find((h) => COLUMN_HINTS[key].test(h.trim()));
    if (match) out[key] = match;
  }
  return out;
}

export interface LedgerGroup {
  account: string;
  total: number;          // net spend (debits minus credits)
  lines: number;
  descriptions: string[];
  vendors: string[];
  firstDate?: string;
  lastDate?: string;
  suggestion: SpendSuggestion;
}

/** Net spend per account. Rows without an account or amount are skipped and counted. */
export function groupLedger(rows: Array<Record<string, unknown>>, cols: LedgerColumns): { groups: LedgerGroup[]; skippedRows: number } {
  const map = new Map<string, Omit<LedgerGroup, "suggestion">>();
  let skippedRows = 0;
  for (const row of rows) {
    const account = String(row[cols.account ?? ""] ?? "").trim();
    let amount: number | null = null;
    if (cols.debit || cols.credit) {
      const d = parseAmount(row[cols.debit ?? ""]) ?? 0;
      const c = parseAmount(row[cols.credit ?? ""]) ?? 0;
      amount = d || c ? d - c : null;
    }
    if (amount == null && cols.amount) amount = parseAmount(row[cols.amount]);
    if (!account || amount == null) { skippedRows++; continue; }
    const g = map.get(account) ?? { account, total: 0, lines: 0, descriptions: [], vendors: [] };
    g.total += amount;
    g.lines++;
    const desc = String(row[cols.description ?? ""] ?? "").trim();
    const vendor = String(row[cols.vendor ?? ""] ?? "").trim();
    if (desc && g.descriptions.length < 25 && !g.descriptions.includes(desc)) g.descriptions.push(desc);
    if (vendor && g.vendors.length < 25 && !g.vendors.includes(vendor)) g.vendors.push(vendor);
    const date = String(row[cols.date ?? ""] ?? "").trim();
    if (date) {
      if (!g.firstDate || date < g.firstDate) g.firstDate = date;
      if (!g.lastDate || date > g.lastDate) g.lastDate = date;
    }
    map.set(account, g);
  }
  const groups = [...map.values()]
    .map((g) => ({ ...g, total: Math.round(g.total * 100) / 100, suggestion: suggestForAccount(g.account, g.descriptions, g.vendors) }))
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  return { groups, skippedRows };
}

/** Library spend factor (category 1 variant) whose activity name starts with the prefix. */
export function findSpendFactor<T extends { activityType: string; scopeCategory: string | null; unit: string; isActive?: boolean | null }>(factors: T[], prefix?: string): T | undefined {
  if (!prefix) return undefined;
  return factors.find((f) => f.isActive !== false && f.scopeCategory === C1 && /\/USD$/i.test(f.unit) && f.activityType.startsWith(prefix));
}

export const SPEND_RULE_COUNT = RULES.length;

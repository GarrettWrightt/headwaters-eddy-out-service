/**
 * Compliance deadline engine.
 *
 * A catalog of climate-disclosure regulations with a suggested annual deadline
 * each. Dates and applicability move often, so the catalog gives a starting
 * point and every obligation stores its own confirmed due date that the
 * consultant can override. Nothing here is legal advice; confirm with the
 * regulator.
 */
export type ComplianceFrequency = "annual" | "biennial" | "once";

export interface Regulation {
  id: string;
  name: string;
  shortName: string;
  jurisdiction: string;
  authority: string;
  summary: string;
  coverage: string;
  frequency: ComplianceFrequency;
  /** Suggested filing date in the year after the reporting year. */
  due: { monthOffsetFromYearEnd: number; day: number };
  url: string;
}

// monthOffsetFromYearEnd counts months after a December year end. 6 => end of June next year.
export const REGULATIONS: Regulation[] = [
  {
    id: "ghg_inventory", name: "Annual GHG inventory", shortName: "GHG inventory", jurisdiction: "Internal", authority: "GHG Protocol",
    summary: "The base annual greenhouse gas inventory every other disclosure draws from.", coverage: "Scope 1, 2 and 3",
    frequency: "annual", due: { monthOffsetFromYearEnd: 3, day: 31 }, url: "https://ghgprotocol.org/corporate-standard",
  },
  {
    id: "sb253", name: "California SB 253 (Climate Corporate Data Accountability Act)", shortName: "California SB 253", jurisdiction: "California, USA", authority: "CARB",
    summary: "Scope 1 and 2 reporting for companies doing business in California above the revenue threshold. Scope 3 was enjoined by the Ninth Circuit in November 2026 and is tracked for readiness only.", coverage: "Scope 1 and 2",
    frequency: "annual", due: { monthOffsetFromYearEnd: 6, day: 30 }, url: "https://ww2.arb.ca.gov/our-work/programs/climate-corporate-data-accountability-act",
  },
  {
    id: "sb261", name: "California SB 261 (Climate-Related Financial Risk)", shortName: "California SB 261", jurisdiction: "California, USA", authority: "CARB",
    summary: "A climate-related financial risk report aligned with the TCFD framework.", coverage: "Climate risk disclosure",
    frequency: "biennial", due: { monthOffsetFromYearEnd: 1, day: 1 }, url: "https://ww2.arb.ca.gov/our-work/programs/climate-related-financial-risk-act",
  },
  {
    id: "csrd", name: "EU Corporate Sustainability Reporting Directive (ESRS E1)", shortName: "EU CSRD", jurisdiction: "European Union", authority: "EFRAG / national regulators",
    summary: "Sustainability statement in the management report under the ESRS standards, with limited assurance required.", coverage: "Scope 1, 2 and 3, plus assurance",
    frequency: "annual", due: { monthOffsetFromYearEnd: 4, day: 30 }, url: "https://finance.ec.europa.eu/capital-markets-union-and-financial-markets/company-reporting-and-auditing/company-reporting/corporate-sustainability-reporting_en",
  },
  {
    id: "vsme", name: "EU Voluntary SME Standard (VSME)", shortName: "EU VSME", jurisdiction: "European Union", authority: "EFRAG",
    summary: "A voluntary standard for SMEs, often requested by larger customers and banks.", coverage: "Scope 1, 2 and basic 3",
    frequency: "annual", due: { monthOffsetFromYearEnd: 6, day: 30 }, url: "https://www.efrag.org/en/projects/voluntary-reporting-standard-for-smes-vsme/concluded",
  },
  {
    id: "cdp", name: "CDP Climate Change questionnaire", shortName: "CDP", jurisdiction: "Global", authority: "CDP",
    summary: "The annual CDP climate disclosure questionnaire, requested by investors and customers.", coverage: "Scope 1, 2 and 3",
    frequency: "annual", due: { monthOffsetFromYearEnd: 8, day: 15 }, url: "https://www.cdp.net/en/companies",
  },
  {
    id: "secr", name: "UK Streamlined Energy and Carbon Reporting (SECR)", shortName: "UK SECR", jurisdiction: "United Kingdom", authority: "Companies House",
    summary: "Energy use and carbon emissions disclosed in the company's annual report.", coverage: "Scope 1, 2 and partial 3",
    frequency: "annual", due: { monthOffsetFromYearEnd: 9, day: 30 }, url: "https://www.gov.uk/government/publications/academy-trust-financial-management-good-practice-guides/streamlined-energy-and-carbon-reporting",
  },
  {
    id: "issb_s2", name: "IFRS S2 Climate-related Disclosures (ISSB)", shortName: "IFRS S2", jurisdiction: "Adopting jurisdictions", authority: "ISSB / local regulator",
    summary: "Climate disclosures filed alongside financial statements where the jurisdiction has adopted ISSB standards.", coverage: "Scope 1, 2 and 3",
    frequency: "annual", due: { monthOffsetFromYearEnd: 4, day: 30 }, url: "https://www.ifrs.org/issued-standards/ifrs-sustainability-standards-navigator/ifrs-s2-climate-related-disclosures/",
  },
];

export const regulationById = (id: string): Regulation | undefined => REGULATIONS.find((r) => r.id === id);

/** Suggested due date for a reporting year (year end assumed December of reportingYear). */
export function suggestDueDate(reg: Regulation, reportingYear: number): Date {
  // Year end is December of the reporting year; add the offset in whole months.
  const abs = 11 + reg.due.monthOffsetFromYearEnd;
  const year = reportingYear + Math.floor(abs / 12);
  const month = abs % 12;
  const day = Math.min(reg.due.day, daysInMonth(year, month));
  return new Date(Date.UTC(year, month, day));
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

export type ObligationUrgency = "overdue" | "due_soon" | "upcoming" | "filed" | "not_applicable";

export function obligationUrgency(opts: { status: string; dueDate: Date | string | null }, now = Date.now()): { urgency: ObligationUrgency; daysLeft: number | null } {
  if (opts.status === "filed") return { urgency: "filed", daysLeft: null };
  if (opts.status === "not_applicable") return { urgency: "not_applicable", daysLeft: null };
  if (!opts.dueDate) return { urgency: "upcoming", daysLeft: null };
  const due = new Date(opts.dueDate).getTime();
  const daysLeft = Math.ceil((due - now) / 86_400_000);
  if (daysLeft < 0) return { urgency: "overdue", daysLeft };
  if (daysLeft <= 45) return { urgency: "due_soon", daysLeft };
  return { urgency: "upcoming", daysLeft };
}

export const obligationStatuses = ["tracking", "in_progress", "filed", "not_applicable"] as const;
export const COMPLIANCE_DISCLAIMER = "Headwaters tracks deadlines you confirm. Regulations and dates change; verify applicability and exact dates with each regulator. This is not legal advice.";

import { z } from "zod";

/**
 * Supplier data requests. A supplier answers with the headline figures of the
 * EFRAG VSME basic module (B3: Scope 1, Scope 2, optional Scope 3, revenue)
 * or with the emissions they allocate to the requesting customer. Headwaters
 * turns the answer into a supplier-specific Scope 3 figure that replaces the
 * spend-based estimate for that supplier.
 */
export const supplierResponseSchema = z.object({
  companyName: z.string().trim().min(1).max(200),
  contactName: z.string().trim().max(200).optional().default(""),
  reportingYear: z.coerce.number().int().min(2000).max(2100),
  // Option A: emissions the supplier allocates to this customer.
  allocatedTco2e: z.coerce.number().min(0).max(1e9).optional(),
  // Option B: company totals plus revenue, allocated by our share of their revenue.
  scope1Tco2e: z.coerce.number().min(0).max(1e9).optional(),
  scope2LocationTco2e: z.coerce.number().min(0).max(1e9).optional(),
  scope2MarketTco2e: z.coerce.number().min(0).max(1e9).optional(),
  scope3Tco2e: z.coerce.number().min(0).max(1e10).optional(),
  revenue: z.coerce.number().positive().max(1e13).optional(),
  revenueCurrency: z.string().trim().length(3).toUpperCase().optional().default("USD"),
  methodology: z.enum(["ghg_protocol", "iso_14064", "other"]).default("ghg_protocol"),
  thirdPartyVerified: z.coerce.boolean().default(false),
  verifier: z.string().trim().max(200).optional().default(""),
  hasReductionTarget: z.coerce.boolean().default(false),
  notes: z.string().trim().max(2000).optional().default(""),
  // Consent to share these company-level figures with other Headwaters customers who buy from this supplier.
  shareWithNetwork: z.coerce.boolean().default(false),
  companyDomain: z.string().trim().max(200).optional().default(""),
}).refine((r) => r.allocatedTco2e != null || (r.scope1Tco2e != null && (r.scope2MarketTco2e != null || r.scope2LocationTco2e != null) && r.revenue != null), {
  message: "Give either the emissions allocated to this customer, or Scope 1, Scope 2 and revenue.",
});
export type SupplierResponse = z.infer<typeof supplierResponseSchema>;

export interface SupplierAllocation {
  tco2e: number | null;
  method: "supplier_allocated" | "revenue_share" | "none";
  includesScope3: boolean;
  explanation: string;
  warnings: string[];
}

/**
 * Emissions attributable to the customer. Revenue-share allocation multiplies
 * the supplier's Scope 1 + 2 (market-based where given, plus Scope 3 when
 * reported) by spend / supplier revenue, which needs both in one currency.
 */
export function allocateSupplierEmissions(response: SupplierResponse, spend: number | null | undefined, spendCurrency = "USD"): SupplierAllocation {
  const warnings: string[] = [];
  if (!response.thirdPartyVerified) warnings.push("Figures are not third-party verified.");
  if (response.methodology === "other") warnings.push("The supplier did not follow the GHG Protocol or ISO 14064.");

  if (response.allocatedTco2e != null) {
    return {
      tco2e: response.allocatedTco2e,
      method: "supplier_allocated",
      includesScope3: false,
      explanation: `${response.companyName} allocated ${fmt(response.allocatedTco2e)} tCO2e of its ${response.reportingYear} emissions to you.`,
      warnings,
    };
  }

  const scope2 = response.scope2MarketTco2e ?? response.scope2LocationTco2e ?? 0;
  if (response.scope2MarketTco2e == null) warnings.push("Scope 2 is location-based; the supplier gave no market-based figure.");
  const base = (response.scope1Tco2e ?? 0) + scope2 + (response.scope3Tco2e ?? 0);
  if (!spend || spend <= 0) {
    return { tco2e: null, method: "none", includesScope3: response.scope3Tco2e != null, explanation: "Enter your annual spend with this supplier to allocate its emissions by revenue share.", warnings };
  }
  if (!response.revenue) {
    return { tco2e: null, method: "none", includesScope3: false, explanation: "The supplier gave no revenue, so its emissions cannot be allocated.", warnings };
  }
  if ((response.revenueCurrency || "USD") !== spendCurrency.toUpperCase()) {
    return { tco2e: null, method: "none", includesScope3: false, explanation: `Supplier revenue is in ${response.revenueCurrency} but your spend is in ${spendCurrency}. Convert one of them first.`, warnings };
  }
  const share = spend / response.revenue;
  if (share > 1) warnings.push("Your spend is larger than the supplier's revenue. Check both figures.");
  if (response.scope3Tco2e == null) warnings.push("The supplier reported no Scope 3, so its upstream emissions are not included.");
  const tco2e = base * Math.min(share, 1);
  return {
    tco2e,
    method: "revenue_share",
    includesScope3: response.scope3Tco2e != null,
    explanation: `${fmt(base)} tCO2e (Scope 1 + 2${response.scope3Tco2e != null ? " + 3" : ""}) × your spend ${fmt(spend)} / revenue ${fmt(response.revenue)} ${response.revenueCurrency} = ${fmt(tco2e)} tCO2e.`,
    warnings,
  };
}

function fmt(n: number) {
  return n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 3 : 1 });
}

export const supplierRequestStatuses = ["sent", "responded", "applied", "cancelled"] as const;
export type SupplierRequestStatus = (typeof supplierRequestStatuses)[number];

/**
 * Normalize a supplier name so the same company matches across projects:
 * lowercase, drop punctuation and common legal suffixes (inc, ltd, llc...).
 */
/** Normalize a company domain for matching: lowercase, strip scheme, www and path. */
export function normalizeDomain(input: string): string {
  const t = (input || "").toLowerCase().trim().replace(/^https?:\/\//, "").replace(/^www\./, "");
  const host = t.split(/[\/?#]/)[0];
  // Accept a bare domain or derive one from an email address.
  const fromEmail = host.includes("@") ? host.split("@")[1] : host;
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(fromEmail) ? fromEmail : "";
}

export function normalizeSupplierName(name: string): string {
  return (name || "")
    .toLowerCase()
    .replace(/[.,/&]+/g, " ")
    .replace(/\b(inc|incorporated|ltd|limited|llc|llp|lp|plc|gmbh|co|corp|corporation|company|group|holdings|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

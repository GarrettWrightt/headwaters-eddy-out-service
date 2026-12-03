import { z } from "zod";

/**
 * Inventory templates: the setup a consultant repeats for similar clients.
 * Applying one never overwrites: existing boundary decisions, data requests
 * (by title) and reduction actions (by name) are left alone.
 */
export interface TemplatePayload {
  boundary: Array<{ target: string; status: "applicable" | "not_relevant" | "excluded" | "awaiting_assessment"; reason: string }>;
  dataTasks: Array<{ title: string; details?: string; scopeCategory?: string }>;
  reductionActions: Array<{ name: string; category: string; scope: number; lifetimeYears?: number | null; notes?: string | null }>;
  settings: { consolidationApproach?: string | null; recalcThresholdPct?: number; planDiscountRatePct?: number };
}

export const templatePayloadSchema: z.ZodType<TemplatePayload> = z.object({
  boundary: z.array(z.object({ target: z.string().max(80), status: z.enum(["applicable", "not_relevant", "excluded", "awaiting_assessment"]), reason: z.string().max(2000) })).max(60),
  dataTasks: z.array(z.object({ title: z.string().max(200), details: z.string().max(2000).optional(), scopeCategory: z.string().max(64).optional() })).max(60),
  reductionActions: z.array(z.object({ name: z.string().max(200), category: z.string().max(40), scope: z.number().int().min(1).max(3), lifetimeYears: z.number().int().nullable().optional(), notes: z.string().max(2000).nullable().optional() })).max(60),
  settings: z.object({ consolidationApproach: z.string().nullable().optional(), recalcThresholdPct: z.number().optional(), planDiscountRatePct: z.number().optional() }),
});

const S3 = (key: string, status: TemplatePayload["boundary"][number]["status"], reason: string) => ({ target: `category:3:${key}`, status, reason });
const COMMON_TASKS = [
  { title: "Electricity bills for the reporting year", details: "All 12 monthly bills for every metered site, showing kWh used.", scopeCategory: "purchased_electricity" },
  { title: "Natural gas or heating fuel bills", details: "Monthly bills showing therms, kWh or gallons for each site.", scopeCategory: "stationary_combustion" },
  { title: "General ledger export", details: "Full-year GL or P&L detail as CSV or Excel, from QuickBooks, Xero or your accounting tool.", scopeCategory: "cat1_purchased_goods" },
];

export const BUILTIN_TEMPLATES: Array<{ id: string; name: string; description: string; payload: TemplatePayload }> = [
  {
    id: "builtin:office",
    name: "Office-based services firm",
    description: "Consulting, legal, accounting, software. Scope 3 is mostly purchased services, travel and commuting.",
    payload: {
      boundary: [
        S3("cat1_purchased_goods", "applicable", "Screened as relevant: size. Planned method: Spend-based. Purchased services are the largest Scope 3 source for office firms."),
        S3("cat3_fuel_energy", "applicable", "Screened as relevant: size. Planned method: average-data from Scope 1 and 2 activity."),
        S3("cat6_business_travel", "applicable", "Screened as relevant: size, influence. Planned method: Distance-based (passenger-km)."),
        S3("cat7_commuting", "applicable", "Screened as relevant: size, influence. Planned method: Employee survey (distance and mode)."),
        S3("cat9_downstream_transport", "not_relevant", "Screened: meets none of the GHG Protocol relevance criteria. The firm sells services only."),
        S3("cat10_processing", "not_relevant", "Screened: meets none of the GHG Protocol relevance criteria. No intermediate products are sold."),
        S3("cat11_use_of_sold", "not_relevant", "Screened: meets none of the GHG Protocol relevance criteria. Services use no energy after delivery."),
        S3("cat12_end_of_life", "not_relevant", "Screened: meets none of the GHG Protocol relevance criteria. No physical products are sold."),
        S3("cat14_franchises", "not_relevant", "Screened: meets none of the GHG Protocol relevance criteria. Not a franchisor."),
      ],
      dataTasks: [...COMMON_TASKS, { title: "Business travel report", details: "Travel agency or expense report with flights (origin, destination, class), hotel nights and car rental.", scopeCategory: "cat6_business_travel" }, { title: "Employee commuting survey results", details: "Headcount by site, plus survey answers on distance, mode and days in the office.", scopeCategory: "cat7_commuting" }],
      reductionActions: [
        { name: "Buy renewable electricity (PPA, green tariff or RECs)", category: "renewable_electricity", scope: 2, lifetimeYears: 10 },
        { name: "Travel policy: rail for short trips, fewer long-haul flights", category: "travel", scope: 3, lifetimeYears: 5 },
        { name: "Engage top suppliers on their own targets", category: "supply_chain", scope: 3, lifetimeYears: 5 },
      ],
      settings: { consolidationApproach: "operational_control" },
    },
  },
  {
    id: "builtin:manufacturer",
    name: "Manufacturer",
    description: "Plants with process heat and fleets. Purchased materials, freight and sold products dominate Scope 3.",
    payload: {
      boundary: [
        S3("cat1_purchased_goods", "applicable", "Screened as relevant: size, influence, sector guidance. Planned method: Supplier-specific."),
        S3("cat2_capital_goods", "applicable", "Screened as relevant: size. Planned method: Spend-based on capital expenditure."),
        S3("cat3_fuel_energy", "applicable", "Screened as relevant: size. Planned method: average-data from Scope 1 and 2 activity."),
        S3("cat4_upstream_transport", "applicable", "Screened as relevant: size, outsourcing. Planned method: Distance-based (tonne-km)."),
        S3("cat5_waste", "applicable", "Screened as relevant: size. Planned method: Waste-type-specific (tonnes by treatment)."),
        S3("cat9_downstream_transport", "awaiting_assessment", "Depends on delivery terms; confirm who pays for outbound freight."),
        S3("cat12_end_of_life", "applicable", "Screened as relevant: stakeholders, sector guidance. Planned method: Waste-type-specific by material."),
        S3("cat14_franchises", "not_relevant", "Screened: meets none of the GHG Protocol relevance criteria. Not a franchisor."),
      ],
      dataTasks: [...COMMON_TASKS, { title: "Fleet fuel records", details: "Fuel card export or receipts with litres or gallons by fuel type.", scopeCategory: "mobile_combustion" }, { title: "Refrigerant service logs", details: "HVAC and refrigeration service records showing refrigerant type and kg added.", scopeCategory: "fugitive_emissions" }, { title: "Waste hauler reports", details: "Tonnes collected by waste stream (landfill, recycling, compost).", scopeCategory: "cat5_waste" }, { title: "Inbound freight: shipment weights and distances", details: "Carrier reports with weight, origin, destination and mode.", scopeCategory: "cat4_upstream_transport" }],
      reductionActions: [
        { name: "Boiler tune-up, insulation and heat recovery", category: "efficiency", scope: 1, lifetimeYears: 10 },
        { name: "Heat pumps to replace gas heating", category: "electrification", scope: 1, lifetimeYears: 15 },
        { name: "Refrigerant leak detection and low-GWP replacement", category: "refrigerants", scope: 1, lifetimeYears: 10 },
        { name: "Buy renewable electricity (PPA, green tariff or RECs)", category: "renewable_electricity", scope: 2, lifetimeYears: 10 },
      ],
      settings: { consolidationApproach: "operational_control" },
    },
  },
  {
    id: "builtin:logistics",
    name: "Transport and logistics",
    description: "Fleets and depots. Fuel dominates Scope 1; subcontracted haulage is the main Scope 3 source.",
    payload: {
      boundary: [
        S3("cat3_fuel_energy", "applicable", "Screened as relevant: size. Planned method: average-data from Scope 1 and 2 activity."),
        S3("cat4_upstream_transport", "applicable", "Screened as relevant: size, outsourcing, sector guidance. Planned method: Distance-based (tonne-km)."),
        S3("cat2_capital_goods", "applicable", "Screened as relevant: size. Planned method: Spend-based on capital expenditure (vehicles)."),
        S3("cat10_processing", "not_relevant", "Screened: meets none of the GHG Protocol relevance criteria. No products are sold for processing."),
        S3("cat11_use_of_sold", "not_relevant", "Screened: meets none of the GHG Protocol relevance criteria. Transport services use no energy after delivery."),
      ],
      dataTasks: [...COMMON_TASKS, { title: "Fleet fuel records by vehicle", details: "Fuel card export with litres or gallons by vehicle and fuel type.", scopeCategory: "mobile_combustion" }, { title: "Subcontracted haulage: tonne-km by mode", details: "Subcontractor reports with weight and distance per job, or total tonne-km by mode.", scopeCategory: "cat4_upstream_transport" }],
      reductionActions: [
        { name: "Electrify the vehicle fleet", category: "electrification", scope: 1, lifetimeYears: 8 },
        { name: "Route optimisation and eco-driving training", category: "efficiency", scope: 1, lifetimeYears: 5 },
        { name: "Buy renewable electricity (PPA, green tariff or RECs)", category: "renewable_electricity", scope: 2, lifetimeYears: 10 },
      ],
      settings: { consolidationApproach: "operational_control" },
    },
  },
];

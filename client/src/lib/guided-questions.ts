import { Flame, Zap, Link2 } from "lucide-react";

export interface GuidedQuestion {
  key: string;
  prompt: string;
  helper: string;
  whereToFind: string;
  unit: string;
  unitLabel: string;
  scopeCategory: string;
  description: string;
  defaultFactor: number; // kgCO2e per unit
  isBillScannable?: boolean; // show "Scan a bill" shortcut
}

export interface DocumentNeeded {
  label: string;
  example: string;
}

export interface ScopeStep {
  scope: 1 | 2 | 3;
  title: string;
  intro: string;
  icon: typeof Flame;
  documentsNeeded: DocumentNeeded[];
  questions: GuidedQuestion[];
}

export const FACTOR_SOURCE = "Headwaters guided estimate";

export const SCOPE_STEPS: ScopeStep[] = [
  {
    scope: 1,
    title: "Scope 1 — Direct emissions",
    intro:
      "These come from fuel you burn directly or gases that leak from your own equipment. Fill in what applies — leave the rest blank.",
    icon: Flame,
    documentsNeeded: [
      { label: "Gas bills", example: "Monthly or quarterly natural gas invoices showing kWh or therms used" },
      { label: "Fuel receipts / cards", example: "Petrol or diesel spend records from fuel cards, receipts, or fleet management" },
      { label: "Maintenance records", example: "HVAC or refrigeration service reports showing refrigerant top-up amounts" },
    ],
    questions: [
      {
        key: "natural_gas",
        prompt: "How much natural gas did you use for heating?",
        helper: "Check your gas bill — it usually shows kWh or therms used over the period.",
        whereToFind: "Your gas bill or supplier invoice — look for 'kWh consumed' or 'units used'. Gas meters often show cubic metres; multiply by ~11.2 to convert to kWh.",
        unit: "kWh",
        unitLabel: "kWh of gas",
        scopeCategory: "stationary_combustion",
        description: "Natural gas — heating",
        defaultFactor: 0.18316,
        isBillScannable: true,
      },
      {
        key: "fleet_diesel",
        prompt: "How much diesel did your company vehicles use?",
        helper: "From fuel cards or receipts. Skip if you don't own vehicles.",
        whereToFind: "Fuel card statements, fleet management software, or receipts kept by drivers. You may need to sum individual transactions over the period.",
        unit: "litres",
        unitLabel: "litres of diesel",
        scopeCategory: "mobile_combustion",
        description: "Company vehicles — diesel",
        defaultFactor: 2.51233,
        isBillScannable: true,
      },
      {
        key: "fleet_petrol",
        prompt: "How much petrol/gasoline did your company vehicles use?",
        helper: "From fuel cards or receipts.",
        whereToFind: "Same as diesel — fuel card statements or driver receipts, summed over the reporting period.",
        unit: "litres",
        unitLabel: "litres of petrol",
        scopeCategory: "mobile_combustion",
        description: "Company vehicles — petrol",
        defaultFactor: 2.31495,
        isBillScannable: true,
      },
      {
        key: "refrigerant",
        prompt: "Did you refill any refrigerant or air-conditioning gas?",
        helper: "From maintenance records — the amount of refrigerant topped up.",
        whereToFind: "HVAC/refrigeration maintenance reports — the engineer's job sheet should list the refrigerant type and kg recharged.",
        unit: "kg",
        unitLabel: "kg of refrigerant (R134a)",
        scopeCategory: "fugitive_emissions",
        description: "Refrigerant top-up (R134a)",
        defaultFactor: 1430,
        isBillScannable: false,
      },
    ],
  },
  {
    scope: 2,
    title: "Scope 2 — Purchased energy",
    intro:
      "These come from the energy you buy from a utility. Most businesses only need the electricity question.",
    icon: Zap,
    documentsNeeded: [
      { label: "Electricity bills", example: "Monthly or quarterly utility invoices showing kWh consumed" },
      { label: "Smart meter data", example: "Half-hourly or monthly export from your smart meter portal" },
      { label: "District heat invoices", example: "Bills from your district heating provider (if applicable)" },
    ],
    questions: [
      {
        key: "electricity",
        prompt: "How much electricity did you purchase?",
        helper: "Your electricity bill shows kWh used over the billing period.",
        whereToFind: "Your electricity bill — look for 'kWh' or 'units consumed'. Add up all bills covering the reporting period. Smart meters often have an online portal with exact totals.",
        unit: "kWh",
        unitLabel: "kWh of electricity",
        scopeCategory: "purchased_electricity",
        description: "Purchased electricity",
        defaultFactor: 0.4,
        isBillScannable: true,
      },
      {
        key: "district_heat",
        prompt: "Did you buy any district heating or steam?",
        helper: "Only applies if you purchase heat/steam from a network. Skip otherwise.",
        whereToFind: "Invoice from your district heating supplier — look for MWh or kWh consumed.",
        unit: "kWh",
        unitLabel: "kWh of heat/steam",
        scopeCategory: "purchased_heat_steam",
        description: "Purchased heat / steam",
        defaultFactor: 0.17,
        isBillScannable: true,
      },
    ],
  },
  {
    scope: 3,
    title: "Scope 3 — Value chain",
    intro:
      "Everything else — travel, commuting, waste, and what you buy. Estimates are fine here; you can refine them later.",
    icon: Link2,
    documentsNeeded: [
      { label: "Travel booking confirmations", example: "Flight, train or hotel bookings from your travel system or email" },
      { label: "Expense claims", example: "Employee mileage or travel expenses records" },
      { label: "Waste invoices", example: "Waste collection receipts or manifests showing kg collected" },
      { label: "Finance / procurement data", example: "Total spend on goods and services from your accounts system" },
    ],
    questions: [
      {
        key: "air_travel",
        prompt: "How much did your team fly for business?",
        helper: "Total passenger-kilometres. Roughly: one-way distance × number of travellers.",
        whereToFind: "Travel booking system, corporate travel agent reports, or expense claims. Multiply flight distance (km) by number of passengers. London–NYC ≈ 5,500 km one-way.",
        unit: "passenger-km",
        unitLabel: "passenger-km flown",
        scopeCategory: "cat6_business_travel",
        description: "Business air travel",
        defaultFactor: 0.15,
        isBillScannable: true,
      },
      {
        key: "commuting",
        prompt: "How far do employees commute by car (total)?",
        helper: "Estimate total kilometres driven commuting over the period.",
        whereToFind: "Employee commuting survey (even a rough one), or estimate from average distance × days worked × headcount. A simple staff survey is the most accurate source.",
        unit: "km",
        unitLabel: "km commuted by car",
        scopeCategory: "cat7_employee_commuting",
        description: "Employee commuting — car",
        defaultFactor: 0.17,
        isBillScannable: false,
      },
      {
        key: "waste",
        prompt: "How much waste did you send to landfill?",
        helper: "From waste collection invoices, in kilograms.",
        whereToFind: "Waste collection invoices or manifests from your waste contractor — they usually show weight in kg or tonnes per collection.",
        unit: "kg",
        unitLabel: "kg of waste",
        scopeCategory: "cat5_waste",
        description: "Waste to landfill",
        defaultFactor: 0.45,
        isBillScannable: true,
      },
      {
        key: "purchased_goods",
        prompt: "Roughly how much did you spend on goods & services?",
        helper: "A spend-based estimate. Enter total spend in USD.",
        whereToFind: "Your accounts payable or procurement system — total spend on goods and services for the period, excluding payroll.",
        unit: "USD",
        unitLabel: "USD spent",
        scopeCategory: "cat1_purchased_goods",
        description: "Purchased goods & services (spend-based)",
        defaultFactor: 0.3,
        isBillScannable: false,
      },
    ],
  },
];

export const COUNTRY_LIST = [
  { code: "AU", name: "Australia" },
  { code: "AT", name: "Austria" },
  { code: "BE", name: "Belgium" },
  { code: "BR", name: "Brazil" },
  { code: "CA", name: "Canada" },
  { code: "CN", name: "China" },
  { code: "DK", name: "Denmark" },
  { code: "FI", name: "Finland" },
  { code: "FR", name: "France" },
  { code: "DE", name: "Germany" },
  { code: "GR", name: "Greece" },
  { code: "IN", name: "India" },
  { code: "IE", name: "Ireland" },
  { code: "IT", name: "Italy" },
  { code: "JP", name: "Japan" },
  { code: "MX", name: "Mexico" },
  { code: "NL", name: "Netherlands" },
  { code: "NZ", name: "New Zealand" },
  { code: "NO", name: "Norway" },
  { code: "PL", name: "Poland" },
  { code: "PT", name: "Portugal" },
  { code: "ES", name: "Spain" },
  { code: "SE", name: "Sweden" },
  { code: "CH", name: "Switzerland" },
  { code: "GB", name: "United Kingdom" },
  { code: "US", name: "United States" },
  { code: "OTHER", name: "Other / Global average" },
];

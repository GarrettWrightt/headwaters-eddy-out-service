/**
 * Activity quantities stay in the units the user entered. Only the quantity
 * passed to a published factor is converted; factor values are never relabeled.
 */
type Dimension = "volume" | "mass" | "distance" | "passenger-distance" | "freight-distance" | "area" | "energy" | "energy-net-cv" | "USD" | "GBP" | "EUR" | "count" | "room-night" | "fte-hour";
type Unit = { label: string; dimension: Dimension; scale: number };
const definitions: Array<[Unit, string[]]> = [
  [{ label: "litres", dimension: "volume", scale: 1 }, ["l", "litre", "litres", "liter", "liters"]],
  [{ label: "US gallons", dimension: "volume", scale: 3.785411784 }, ["us gallon", "us gallons", "us gal", "gal us", "gallon us", "gallons us"]],
  [{ label: "UK imperial gallons", dimension: "volume", scale: 4.54609 }, ["imperial gallon", "imperial gallons", "uk gallon", "uk gallons", "uk imperial gallons", "imp gal"]],
  [{ label: "million litres", dimension: "volume", scale: 1e6 }, ["million litres", "million liters", "ml (million litres)"]],
  [{ label: "m³", dimension: "volume", scale: 1000 }, ["m3", "m³", "cubic metre", "cubic metres", "cubic meter", "cubic meters"]],
  // scf: standard cubic feet, as US gas factors publish them
  [{ label: "ft³", dimension: "volume", scale: 28.316846592 }, ["ft3", "ft³", "cubic feet", "cubic foot", "scf", "standard cubic feet", "standard cubic foot"]],
  [{ label: "kg", dimension: "mass", scale: 1 }, ["kg", "kilogram", "kilograms"]],
  [{ label: "g", dimension: "mass", scale: 0.001 }, ["g", "gram", "grams"]],
  [{ label: "lb", dimension: "mass", scale: 0.45359237 }, ["lb", "lbs", "pound", "pounds"]],
  [{ label: "tonnes", dimension: "mass", scale: 1000 }, ["t", "tonne", "tonnes", "metric ton", "metric tons", "metric tonne", "metric tonnes"]],
  [{ label: "US short tons", dimension: "mass", scale: 907.18474 }, ["us short ton", "us short tons", "short ton", "short tons", "us ton", "us tons"]],
  [{ label: "km", dimension: "distance", scale: 1 }, ["km", "kilometre", "kilometres", "kilometer", "kilometers", "vehicle-km", "vehicle km"]],
  [{ label: "miles", dimension: "distance", scale: 1.609344 }, ["mi", "mile", "miles", "vehicle-mile", "vehicle-miles"]],
  [{ label: "passenger-km", dimension: "passenger-distance", scale: 1 }, ["passenger-km", "passenger km", "passenger.km", "pkm", "pass.km"]],
  [{ label: "passenger-miles", dimension: "passenger-distance", scale: 1.609344 }, ["passenger-mile", "passenger-miles", "passenger miles", "passenger mile"]],
  [{ label: "tonne-km", dimension: "freight-distance", scale: 1 }, ["tonne-km", "tonne km", "tonne.km", "tkm", "t.km"]],
  [{ label: "US short ton-miles", dimension: "freight-distance", scale: 0.90718474 * 1.609344 }, ["us short ton-mile", "us short ton-miles", "short ton-mile", "short ton-miles"]],
  [{ label: "m²", dimension: "area", scale: 1 }, ["m2", "m²", "square metre", "square metres", "square meter", "square meters"]],
  [{ label: "ft²", dimension: "area", scale: 0.09290304 }, ["ft2", "ft²", "sq ft", "square feet", "square foot"]],
  // UK bills and DESNZ "Gross CV" kWh are ordinary kWh. Net-CV kWh only matches itself: converting between
  // gross and net calorific value needs a fuel-specific ratio, so it is never done silently.
  [{ label: "kWh", dimension: "energy", scale: 1 }, ["kwh", "kw.h", "kwh (gross cv)"]],
  [{ label: "kWh (Net CV)", dimension: "energy-net-cv", scale: 1 }, ["kwh (net cv)"]],
  [{ label: "MWh", dimension: "energy", scale: 1000 }, ["mwh"]],
  [{ label: "MJ", dimension: "energy", scale: 1 / 3.6 }, ["mj"]],
  [{ label: "GJ", dimension: "energy", scale: 1000 / 3.6 }, ["gj"]],
  [{ label: "US therms", dimension: "energy", scale: 105.4804 / 3.6 }, ["therm", "therms", "us therm", "us therms"]],
  [{ label: "MMBtu", dimension: "energy", scale: 1055.05585262 / 3.6 }, ["mmbtu", "million btu"]],
  [{ label: "USD", dimension: "USD", scale: 1 }, ["usd", "usd spent", "usd capex", "usd invested"]],
  [{ label: "GBP", dimension: "GBP", scale: 1 }, ["gbp"]],
  [{ label: "EUR", dimension: "EUR", scale: 1 }, ["eur"]],
  [{ label: "units", dimension: "count", scale: 1 }, ["unit", "units", "item", "items"]],
  [{ label: "room-nights", dimension: "room-night", scale: 1 }, ["room-night", "room-nights", "room night", "room nights", "room per night", "nights"]],
  [{ label: "FTE working hours", dimension: "fte-hour", scale: 1 }, ["fte working hour", "fte working hours", "fte-hour", "fte-hours"]],
];

export function activityDenominator(value: string): string {
  return (value || "").trim()
    .replace(/^kg\s*co[₂2](?:e|[- ]?eq)?\s*(?:\/|per\s+)/i, "")
    .trim();
}
function normalize(value: string): string {
  return activityDenominator(value).toLowerCase().replace(/[–−]/g, "-").replace(/\s+/g, " ").trim();
}
function definition(value: string): Unit | undefined {
  const normalized = normalize(value);
  const bare = normalized.split(/\s+(?:of|consumed|driven|flown|shipped|commuted|leased|across)\b/)[0];
  return definitions.find(([, aliases]) => aliases.includes(normalized) || aliases.includes(bare))?.[0];
}
/** True when the unit (or a factor unit like "kgCO2e/US gallon") is one the converter understands. */
export function isKnownActivityUnit(value: string): boolean {
  return Boolean(definition(value));
}
export function isUSCountry(country?: string | null): boolean {
  return ["us", "usa", "united states", "united states of america"].includes((country || "").trim().toLowerCase());
}
export class IncompatibleActivityUnitError extends Error {
  constructor(from: string, to: string) {
    super(`Cannot convert "${from}" to the factor unit "${activityDenominator(to)}". Select a compatible factor or enter its published unit. Gallons and tons must specify US or UK/metric; fuel volume cannot be converted to energy without a documented heating value.`);
    this.name = "IncompatibleActivityUnitError";
  }
}
export function convertActivity(value: number, from: string, to: string): number {
  if (!Number.isFinite(value)) throw new Error("Activity quantity must be a finite number.");
  if (normalize(from) && normalize(from) === normalize(to)) return value;
  const a = definition(from), b = definition(to);
  if (!a || !b || a.dimension !== b.dimension) throw new IncompatibleActivityUnitError(from, to);
  return value * a.scale / b.scale;
}
export function activityUnitsCompatible(from: string, to: string): boolean {
  try { convertActivity(1, from, to); return true; } catch { return false; }
}
export function preferredActivityUnit(unit: string, country?: string | null): string {
  if (!isUSCountry(country)) return activityDenominator(unit);
  const parsed = definition(unit);
  if (!parsed) return activityDenominator(unit);
  return ({
    volume: parsed.label === "ft³" || parsed.label === "m³" ? "ft³" : "US gallons",
    mass: parsed.label === "tonnes" || parsed.label === "US short tons" ? "US short tons" : "lb",
    distance: "miles",
    "passenger-distance": "passenger-miles",
    "freight-distance": "US short ton-miles",
    area: "ft²",
    // Electricity is billed in kWh in the US, so kWh/MWh factors keep kWh; fuels and steam use MMBtu.
    energy: parsed.label === "kWh" || parsed.label === "MWh" ? "kWh" : "MMBtu",
  } as Partial<Record<Dimension, string>>)[parsed.dimension] || parsed.label;
}
export function countryUnitText(text: string, country?: string | null): string {
  if (!isUSCountry(country)) return text;
  return text
    .replace(/\bkWh or therms\b/gi, "US therms")
    .replace(/passenger[- ](?:kilometres|kilometers|km)/gi, "passenger-miles")
    .replace(/tonne[- ]km/gi, "US short ton-miles")
    .replace(/\b(?:litres?|liters?)\b/gi, "US gallons")
    .replace(/\b(?:kilometres?|kilometers?|km)\b/gi, "miles")
    .replace(/\b(?:tonnes?|metric tons?)\b/gi, "US short tons")
    .replace(/\b(?:kilograms?|kg)\b/gi, "lb")
    .replace(/m²|\bm2\b/g, "ft²");
}
export function conversionExplanation(quantity: number, inputUnit: string, factorUnit: string): string {
  const result = convertActivity(quantity, inputUnit, factorUnit);
  const unit = activityDenominator(factorUnit);
  return normalize(inputUnit) === normalize(unit)
    ? `Uses ${quantity.toLocaleString()} ${inputUnit} directly with the published factor.`
    : `${quantity.toLocaleString()} ${inputUnit} = ${Number(result.toPrecision(10)).toLocaleString()} ${unit}; only the quantity is converted. The published factor is unchanged.`;
}

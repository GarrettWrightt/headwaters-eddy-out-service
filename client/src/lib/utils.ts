import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatEmissions(valueKg: number): { value: string; unit: string; full: string } {
  const abs = Math.abs(valueKg);
  const sign = valueKg < 0 ? "-" : "";

  if (abs === 0) {
    return { value: "0", unit: "kgCO2e", full: "0 kgCO2e" };
  }

  if (abs < 1) {
    const v = `${sign}${abs.toFixed(3)}`;
    return { value: v, unit: "kgCO2e", full: `${v} kgCO2e` };
  }

  if (abs < 10) {
    const v = `${sign}${abs.toFixed(2)}`;
    return { value: v, unit: "kgCO2e", full: `${v} kgCO2e` };
  }

  if (abs < 1_000) {
    const v = `${sign}${abs.toFixed(1)}`;
    return { value: v, unit: "kgCO2e", full: `${v} kgCO2e` };
  }

  const tonnes = abs / 1_000;

  if (tonnes < 10) {
    const v = `${sign}${tonnes.toFixed(2)}`;
    return { value: v, unit: "tCO2e", full: `${v} tCO2e` };
  }

  if (tonnes < 1_000) {
    const v = `${sign}${tonnes.toFixed(1)}`;
    return { value: v, unit: "tCO2e", full: `${v} tCO2e` };
  }

  if (tonnes < 1_000_000) {
    const v = `${sign}${tonnes.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
    return { value: v, unit: "tCO2e", full: `${v} tCO2e` };
  }

  const kt = tonnes / 1_000;
  const v = `${sign}${kt.toFixed(1)}`;
  return { value: v, unit: "ktCO2e", full: `${v} ktCO2e` };
}

export function formatEmissionsShort(valueKg: number): string {
  return formatEmissions(valueKg).full;
}

// Format a group of emission figures (e.g. Scope 1/2/3) in ONE shared unit and
// precision, chosen from the largest value in the set. Formatting each value on
// its own lets a 5,340 kg figure render as "5.34 tCO2e" next to a 340 kg figure
// as "340.8 kgCO2e", which reads as if the smaller number were larger. Sharing
// the unit keeps the figures directly comparable.
export function formatEmissionsSet(
  valuesKg: number[],
): { value: string; unit: string; full: string }[] {
  const max = valuesKg.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const unit: "kgCO2e" | "tCO2e" | "ktCO2e" =
    max < 1_000 ? "kgCO2e" : max < 1_000_000 ? "tCO2e" : "ktCO2e";
  const div = unit === "kgCO2e" ? 1 : unit === "tCO2e" ? 1_000 : 1_000_000;
  const maxScaled = max / div;
  const digits = maxScaled === 0 ? 0 : maxScaled < 10 ? 2 : maxScaled < 1_000 ? 1 : 0;
  return valuesKg.map((vKg) => {
    const sign = vKg < 0 ? "-" : "";
    const scaled = Math.abs(vKg) / div;
    const v = `${sign}${scaled.toLocaleString(undefined, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })}`;
    return { value: v, unit, full: `${v} ${unit}` };
  });
}

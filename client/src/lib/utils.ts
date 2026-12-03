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

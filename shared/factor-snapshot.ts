import type { EmissionFactor } from "./schema";

/** Written only by server calculations, never reconstructed from today's library. */
export interface FactorSnapshot {
  schemaVersion: 1;
  kind: "catalog" | "custom-library" | "inline" | "guided" | "direct";
  factorId: string | null;
  /** Content hash of the original library record; the library has no revision counter. */
  factorVersion: string | null;
  factor: EmissionFactor | null;
  name: string;
  value: number;
  unit: string;
  source: string;
  year: string | null;
  country: string | null;
  region: string | null;
  approach: string | null;
  gwp: string;
  methodology: string | null;
  conversion: {
    inputQuantity: number;
    inputUnit: string;
    factorQuantity: number;
    factorUnit: string;
    multiplier: number;
  };
  allocation: number;
}

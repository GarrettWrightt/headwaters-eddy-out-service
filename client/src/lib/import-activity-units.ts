import { preferredActivityUnit, convertActivity, activityUnitsCompatible } from "@shared/activity-units";

export interface ImportActivity {
  activityData: number; activityUnit: string;
  customEmissionFactor?: number; notes?: string;
  customFactorUnit?: string;
}
/** Country changes convert the quantity, never just the label or the factor. */
export function importedActivityForCountry<T extends ImportActivity>(entry: T, country?: string | null): T {
  const unit = preferredActivityUnit(entry.activityUnit, country);
  if (unit === entry.activityUnit || !activityUnitsCompatible(entry.activityUnit, unit)) return entry;
  return {
    ...entry,
    activityData: convertActivity(entry.activityData, entry.activityUnit, unit),
    activityUnit: unit,
    customEmissionFactor: entry.customEmissionFactor == null ? undefined
      : entry.customEmissionFactor * convertActivity(1, unit, entry.customFactorUnit || entry.activityUnit),
    customFactorUnit: entry.customEmissionFactor == null ? undefined : unit,
    notes: `${entry.notes || ""}${entry.notes ? " | " : ""}Source quantity: ${entry.activityData} ${entry.activityUnit}; displayed as ${unit}. ${entry.customEmissionFactor == null ? "" : `Source factor: ${entry.customEmissionFactor} kgCO2e/${entry.activityUnit}; converted to the displayed unit.`}`.trim(),
  };
}

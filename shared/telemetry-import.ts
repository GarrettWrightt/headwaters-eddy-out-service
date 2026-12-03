/**
 * Pure engine for importing "sequenced" IoT telemetry feeds (e.g. the
 * pulseCHECKER long-format sensor export: one row per sensor reading, with
 * company/location/device metadata columns alongside a single timestamped
 * value).
 *
 * A feed mixes many sensor types together — most are noise for carbon
 * accounting (fuel temperature, instantaneous flow rate). Two kinds matter:
 *  - cumulative fuel-used meters (Scope 1 mobile combustion fuel burned)
 *  - cumulative engine-hours meters (not an emission source, but useful for
 *    equipment utilization / maintenance tracking)
 *
 * Both are cumulative lifetime counters, so a single reading is not a usage
 * amount — usage is the delta between the current reading and the last one
 * seen for that same sensor. This module only computes that classification +
 * delta logic; it has no I/O.
 */

export const REQUIRED_TELEMETRY_COLUMNS = [
  "company_name",
  "location_name",
  "device_id",
  "device_name",
  "timestamp",
  "sensor_id",
  "name",
  "type",
  "unit",
  "value",
] as const;

export interface TelemetryFeedRow {
  application_id?: string;
  user_id?: string;
  company_id?: string | number;
  company_name: string;
  location_id?: string | number;
  location_name: string;
  timezone?: string;
  hardware_id?: string;
  device_id: string;
  device_name: string;
  timestamp: number | string;
  sensor_id: string;
  name: string;
  channel?: string | number;
  type: string;
  unit: string;
  value: number | string;
}

export type SensorPurpose = "fuel" | "utilization" | "ignore";

const VOLUME_TO_LITRES: Record<string, number> = {
  gal: 3.78541,
  gallon: 3.78541,
  gallons: 3.78541,
  l: 1,
  liter: 1,
  liters: 1,
  litre: 1,
  litres: 1,
};

/** Classify a single sensor reading as fuel / utilization / ignore. */
export function classifySensorReading(row: Pick<TelemetryFeedRow, "name" | "type" | "unit">): SensorPurpose {
  const name = (row.name || "").toLowerCase();
  const type = (row.type || "").toLowerCase();
  const unit = (row.unit || "").toLowerCase();

  const looksLikeFuelName = name.includes("fuel used") || name.includes("total fuel");
  if (type === "vol" || looksLikeFuelName) {
    return "fuel";
  }

  const isTimeUnit = unit === "hours" || unit === "hour" || unit === "hrs";
  const looksLikeHoursName = name.includes("hours of operation") || name.includes("engine hours") || name.includes("run hours");
  if ((type === "time" || isTimeUnit) && (looksLikeHoursName || isTimeUnit)) {
    return "utilization";
  }

  return "ignore";
}

/** Convert a fuel-volume reading to litres. Returns null for an unsupported unit. */
export function normalizeVolumeToLitres(value: number, unit: string): number | null {
  const factor = VOLUME_TO_LITRES[(unit || "").toLowerCase()];
  if (factor === undefined) return null;
  return value * factor;
}

export interface PriorReading {
  lastValue: number;
  lastTimestamp: number;
}

export interface TelemetryPlanRow {
  companyName: string;
  locationName: string;
  deviceId: string;
  deviceName: string;
  sensorId: string;
  sensorName: string;
  channel?: string;
  sensorType: string;
  unit: string;
  purpose: SensorPurpose;
  value: number;
  timestamp: number;
  /** Only set for purpose === "fuel" | "utilization" and a usable delta. */
  delta: number | null;
  /** Delta converted to litres (fuel only). */
  deltaLitres: number | null;
  /** True when no prior reading exists for this sensor — this import just establishes a baseline. */
  isBaseline: boolean;
  /** True when the incoming reading is not newer than what's stored (stale/duplicate import). */
  isStale: boolean;
  /** True when the meter value decreased (likely a meter reset/replacement) — delta is not usable. */
  isReset: boolean;
  warning: string | null;
}

function toEpochMillis(timestamp: number | string): number {
  const n = typeof timestamp === "number" ? timestamp : Number(timestamp);
  return Number.isFinite(n) ? n : NaN;
}

function toFiniteNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Build a per-row import plan for a batch of feed rows, given a lookup of the
 * last known reading (by sensor_id) prior to this import. Pure function — no
 * DB access. Rows classified as "ignore" (or with unusable/missing data) are
 * omitted from the result.
 */
export function buildTelemetryImportPlan(
  rows: TelemetryFeedRow[],
  priorReadings: Map<string, PriorReading>,
): TelemetryPlanRow[] {
  const plan: TelemetryPlanRow[] = [];

  for (const row of rows) {
    const purpose = classifySensorReading(row);
    if (purpose === "ignore") continue;

    const value = toFiniteNumber(row.value);
    const timestamp = toEpochMillis(row.timestamp);
    if (!Number.isFinite(value) || !Number.isFinite(timestamp)) continue;
    if (!row.sensor_id || !row.company_name || !row.location_name) continue;

    const prior = priorReadings.get(row.sensor_id);
    let delta: number | null = null;
    let isBaseline = false;
    let isStale = false;
    let isReset = false;
    let warning: string | null = null;

    if (!prior) {
      isBaseline = true;
      warning = "First time seeing this meter — establishing a baseline. Usage will be calculated on the next import.";
    } else if (timestamp <= prior.lastTimestamp) {
      isStale = true;
      warning = "Reading is not newer than the last import — skipped to avoid double-counting.";
    } else if (value < prior.lastValue) {
      isReset = true;
      warning = "Meter value decreased since the last reading (likely a reset or replacement) — treating this as a new baseline.";
    } else {
      delta = value - prior.lastValue;
    }

    let deltaLitres: number | null = null;
    if (purpose === "fuel" && delta !== null && delta > 0) {
      deltaLitres = normalizeVolumeToLitres(delta, row.unit);
      if (deltaLitres === null) {
        warning = `Unsupported fuel unit "${row.unit}" — could not convert to litres, no emission entry created.`;
      }
    }

    plan.push({
      companyName: row.company_name,
      locationName: row.location_name,
      deviceId: row.device_id,
      deviceName: row.device_name,
      sensorId: row.sensor_id,
      sensorName: row.name,
      channel: row.channel !== undefined ? String(row.channel) : undefined,
      sensorType: row.type,
      unit: row.unit,
      purpose,
      value,
      timestamp,
      delta,
      deltaLitres,
      isBaseline,
      isStale,
      isReset,
      warning,
    });
  }

  return plan;
}

export interface TelemetryGroup {
  companyName: string;
  locationName: string;
  rows: TelemetryPlanRow[];
}

/** Group plan rows by (company, location) — each group maps to one client + project. */
export function groupTelemetryPlanByLocation(plan: TelemetryPlanRow[]): TelemetryGroup[] {
  const groups = new Map<string, TelemetryGroup>();
  for (const row of plan) {
    const key = `${row.companyName}\u0000${row.locationName}`;
    let group = groups.get(key);
    if (!group) {
      group = { companyName: row.companyName, locationName: row.locationName, rows: [] };
      groups.set(key, group);
    }
    group.rows.push(row);
  }
  return Array.from(groups.values());
}

export const GALLON_TO_LITRE = VOLUME_TO_LITRES.gal;

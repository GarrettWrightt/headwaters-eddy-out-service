import { describe, it, expect } from "vitest";
import {
  classifySensorReading,
  normalizeVolumeToLitres,
  buildTelemetryImportPlan,
  groupTelemetryPlanByLocation,
  type TelemetryFeedRow,
  type PriorReading,
} from "../../shared/telemetry-import";

function row(overrides: Partial<TelemetryFeedRow> = {}): TelemetryFeedRow {
  return {
    company_name: "SOUTHERN DEVALL",
    location_name: "TIER 4 M/V LARRY WALKER",
    device_id: "7b9c0e00-aaa3-11ee-a232-8783ff9e45aa",
    device_name: "Fuel Flow Meters",
    timestamp: 1781518710496,
    sensor_id: "7bcbd090-aaa3-11ee-9a3b-4f3f28fdf088",
    name: "Engine Fuel Rate Meter 1",
    channel: 500,
    type: "water_flow",
    unit: "gph",
    value: 205.927357440973,
    ...overrides,
  };
}

describe("classifySensorReading", () => {
  it("classifies a cumulative fuel-used meter as fuel", () => {
    expect(classifySensorReading({ name: "Total Fuel Used Meter 1", type: "vol", unit: "gal" })).toBe("fuel");
  });

  it("classifies engine hours of operation as utilization", () => {
    expect(classifySensorReading({ name: "Engine Hours of Operation Meter 1", type: "time", unit: "hours" })).toBe("utilization");
  });

  it("ignores instantaneous fuel flow rate (gph)", () => {
    expect(classifySensorReading({ name: "Engine Fuel Rate Meter 1", type: "water_flow", unit: "gph" })).toBe("ignore");
  });

  it("ignores fuel temperature", () => {
    expect(classifySensorReading({ name: "Fuel Temperature Meter 1", type: "temp", unit: "f" })).toBe("ignore");
  });

  it("ignores an unrelated sensor with no matching signal", () => {
    expect(classifySensorReading({ name: "Bilge Pump Status", type: "bool", unit: "" })).toBe("ignore");
  });
});

describe("normalizeVolumeToLitres", () => {
  it("converts gallons to litres", () => {
    expect(normalizeVolumeToLitres(1, "gal")).toBeCloseTo(3.78541, 4);
  });

  it("passes litres through unchanged", () => {
    expect(normalizeVolumeToLitres(10, "litres")).toBe(10);
  });

  it("returns null for an unsupported unit", () => {
    expect(normalizeVolumeToLitres(10, "kg")).toBeNull();
  });
});

describe("buildTelemetryImportPlan", () => {
  it("drops ignored sensor rows", () => {
    const plan = buildTelemetryImportPlan([row()], new Map());
    expect(plan).toHaveLength(0);
  });

  it("marks a first-seen fuel meter as a baseline with no delta", () => {
    const plan = buildTelemetryImportPlan(
      [row({ name: "Total Fuel Used Meter 1", type: "vol", unit: "gal", value: 1000 })],
      new Map(),
    );
    expect(plan).toHaveLength(1);
    expect(plan[0].isBaseline).toBe(true);
    expect(plan[0].delta).toBeNull();
    expect(plan[0].deltaLitres).toBeNull();
  });

  it("computes a litres delta for a fuel meter with a prior reading", () => {
    const priors = new Map<string, PriorReading>([
      ["sensor-1", { lastValue: 1000, lastTimestamp: 1000 }],
    ]);
    const plan = buildTelemetryImportPlan(
      [row({ sensor_id: "sensor-1", name: "Total Fuel Used Meter 1", type: "vol", unit: "gal", value: 1100, timestamp: 2000 })],
      priors,
    );
    expect(plan[0].delta).toBe(100);
    expect(plan[0].deltaLitres).toBeCloseTo(378.541, 2);
    expect(plan[0].isBaseline).toBe(false);
    expect(plan[0].isStale).toBe(false);
  });

  it("marks a stale/duplicate reading (timestamp not newer) and does not compute a delta", () => {
    const priors = new Map<string, PriorReading>([
      ["sensor-1", { lastValue: 1000, lastTimestamp: 5000 }],
    ]);
    const plan = buildTelemetryImportPlan(
      [row({ sensor_id: "sensor-1", name: "Total Fuel Used Meter 1", type: "vol", unit: "gal", value: 1100, timestamp: 5000 })],
      priors,
    );
    expect(plan[0].isStale).toBe(true);
    expect(plan[0].delta).toBeNull();
  });

  it("marks a decreased meter value as a reset, not a negative delta", () => {
    const priors = new Map<string, PriorReading>([
      ["sensor-1", { lastValue: 1000, lastTimestamp: 1000 }],
    ]);
    const plan = buildTelemetryImportPlan(
      [row({ sensor_id: "sensor-1", name: "Total Fuel Used Meter 1", type: "vol", unit: "gal", value: 10, timestamp: 2000 })],
      priors,
    );
    expect(plan[0].isReset).toBe(true);
    expect(plan[0].delta).toBeNull();
  });

  it("computes an hours delta for utilization meters without a litres conversion", () => {
    const priors = new Map<string, PriorReading>([
      ["sensor-hours", { lastValue: 100, lastTimestamp: 1000 }],
    ]);
    const plan = buildTelemetryImportPlan(
      [row({ sensor_id: "sensor-hours", name: "Engine Hours of Operation Meter 1", type: "time", unit: "hours", value: 110, timestamp: 2000 })],
      priors,
    );
    expect(plan[0].purpose).toBe("utilization");
    expect(plan[0].delta).toBe(10);
    expect(plan[0].deltaLitres).toBeNull();
  });

  it("flags an unsupported fuel unit instead of creating an entry", () => {
    const priors = new Map<string, PriorReading>([
      ["sensor-1", { lastValue: 100, lastTimestamp: 1000 }],
    ]);
    const plan = buildTelemetryImportPlan(
      [row({ sensor_id: "sensor-1", name: "Total Fuel Used Meter 1", type: "vol", unit: "kg", value: 200, timestamp: 2000 })],
      priors,
    );
    expect(plan[0].deltaLitres).toBeNull();
    expect(plan[0].warning).toMatch(/unsupported fuel unit/i);
  });

  it("skips rows missing required identifying fields", () => {
    const plan = buildTelemetryImportPlan(
      [row({ name: "Total Fuel Used Meter 1", type: "vol", unit: "gal", sensor_id: "" })],
      new Map(),
    );
    expect(plan).toHaveLength(0);
  });
});

describe("groupTelemetryPlanByLocation", () => {
  it("groups plan rows by company + location", () => {
    const priors = new Map<string, PriorReading>();
    const plan = buildTelemetryImportPlan(
      [
        row({ sensor_id: "s1", name: "Total Fuel Used Meter 1", type: "vol", unit: "gal", value: 100 }),
        row({ sensor_id: "s2", company_name: "OTHER CO", location_name: "OTHER VESSEL", name: "Total Fuel Used Meter 2", type: "vol", unit: "gal", value: 200 }),
      ],
      priors,
    );
    const groups = groupTelemetryPlanByLocation(plan);
    expect(groups).toHaveLength(2);
    expect(groups.map(g => g.companyName).sort()).toEqual(["OTHER CO", "SOUTHERN DEVALL"]);
  });
});

import { quantile } from "./portfolio";

/**
 * Cross-industry benchmark ranking. Each signed-off inventory contributes an
 * anonymous intensity sample. Any inventory is then placed against its industry
 * peers across every organization, which a new competitor cannot replicate.
 * Lower intensity is better, so percentile 0 is the lowest-intensity leader.
 */
export const MIN_BENCHMARK_PEERS = 4;

export interface BenchmarkSampleLite {
  perRevenueM: number | null;
  perEmployee: number | null;
  revenueCurrency: string | null;
}

export interface BenchmarkResult {
  metric: "perRevenueM" | "perEmployee";
  value: number;
  peers: number;
  percentile: number;        // 0 = lowest intensity (best), 1 = highest
  median: number;
  p25: number;
  p75: number;
  position: "leader" | "middle" | "laggard";
  unit: string;
}

function rankMetric(value: number, values: number[]): Omit<BenchmarkResult, "metric" | "unit"> {
  const sorted = [...values].sort((a, b) => a - b);
  const below = sorted.filter((v) => v < value).length;
  const equal = sorted.filter((v) => v === value).length;
  const percentile = sorted.length > 1 ? (below + Math.max(0, equal - 1) / 2) / (sorted.length - 1) : 0.5;
  const p25 = quantile(sorted, 0.25);
  const p75 = quantile(sorted, 0.75);
  return { value, peers: sorted.length, percentile, median: quantile(sorted, 0.5), p25, p75, position: value <= p25 ? "leader" : value >= p75 ? "laggard" : "middle" };
}

/**
 * Rank one inventory's intensity against the pool for its industry.
 * `self` is this inventory's own value; the pool includes it.
 */
export function rankBenchmark(
  self: { perRevenueM: number | null; perEmployee: number | null; revenueCurrency: string | null },
  pool: BenchmarkSampleLite[],
): BenchmarkResult[] {
  const out: BenchmarkResult[] = [];
  if (self.perRevenueM != null) {
    const values = pool.filter((s) => s.perRevenueM != null && s.revenueCurrency === self.revenueCurrency).map((s) => s.perRevenueM!);
    if (values.length >= MIN_BENCHMARK_PEERS) out.push({ metric: "perRevenueM", unit: `tCO2e per million ${self.revenueCurrency ?? "revenue"}`, ...rankMetric(self.perRevenueM, values) });
  }
  if (self.perEmployee != null) {
    const values = pool.filter((s) => s.perEmployee != null).map((s) => s.perEmployee!);
    if (values.length >= MIN_BENCHMARK_PEERS) out.push({ metric: "perEmployee", unit: "tCO2e per employee", ...rankMetric(self.perEmployee, values) });
  }
  return out;
}

import { describe, it, expect } from "vitest";
import { rankBenchmark, type BenchmarkSampleLite } from "../../shared/benchmark-ranking";

const s = (perRevenueM: number | null, revenueCurrency = "USD", perEmployee: number | null = null): BenchmarkSampleLite => ({ perRevenueM, perEmployee, revenueCurrency });

describe("benchmark ranking", () => {
  it("needs at least four comparable peers", () => {
    expect(rankBenchmark({ perRevenueM: 10, perEmployee: null, revenueCurrency: "USD" }, [s(10), s(20), s(30)])).toEqual([]);
  });

  it("places an inventory by percentile, lowest intensity is leader", () => {
    const pool = [s(10), s(20), s(30), s(40), s(50)];
    const [r] = rankBenchmark({ perRevenueM: 10, perEmployee: null, revenueCurrency: "USD" }, pool);
    expect(r.metric).toBe("perRevenueM");
    expect(r.peers).toBe(5);
    expect(r.percentile).toBe(0);
    expect(r.position).toBe("leader");
    expect(r.median).toBe(30);
    const [hi] = rankBenchmark({ perRevenueM: 50, perEmployee: null, revenueCurrency: "USD" }, pool);
    expect(hi.position).toBe("laggard");
    expect(hi.percentile).toBe(1);
  });

  it("does not mix currencies for revenue intensity", () => {
    const pool = [s(10, "EUR"), s(20, "EUR"), s(30, "EUR"), s(40, "EUR")];
    expect(rankBenchmark({ perRevenueM: 10, perEmployee: null, revenueCurrency: "USD" }, pool)).toEqual([]);
  });

  it("ranks per-employee across currencies", () => {
    const pool = [s(null, "USD", 2), s(null, "EUR", 4), s(null, "GBP", 6), s(null, "USD", 8)];
    const [r] = rankBenchmark({ perRevenueM: null, perEmployee: 2, revenueCurrency: "USD" }, pool);
    expect(r.metric).toBe("perEmployee");
    expect(r.peers).toBe(4);
  });
});

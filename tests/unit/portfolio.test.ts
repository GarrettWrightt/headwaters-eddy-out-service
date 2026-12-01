import { describe, it, expect } from "vitest";
import { benchmarkRows, portfolioTotals, quantile, type PortfolioRow } from "../../shared/portfolio";

const row = (id: string, perRevenueM: number | null, industry: string | null = null, extra: Partial<PortfolioRow> = {}): PortfolioRow => ({
  projectId: id, projectName: id, clientId: `c-${id}`, clientName: id, industry, periodEnd: "2026-12-31",
  totalMarketT: 100, totalLocationT: 110, scope1T: 10, scope2MarketT: 20, scope3T: 70, entryCount: 5,
  qualityScore: 3, qualityGrade: "Fair", verifiedShare: 0, readiness: {}, signoff: "draft",
  perRevenueM, revenueCurrency: "USD", perEmployee: null, ...extra,
});

describe("portfolio benchmarking", () => {
  it("interpolates quantiles", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([10], 0.75)).toBe(10);
  });

  it("needs at least three comparable inventories", () => {
    expect(benchmarkRows([row("a", 10), row("b", 20)]).size).toBe(0);
  });

  it("uses the industry when it has enough peers, otherwise the whole portfolio", () => {
    const rows = [row("a", 10, "Construction"), row("b", 20, "construction "), row("c", 30, "Construction"), row("d", 500, "Software")];
    const b = benchmarkRows(rows);
    expect(b.get("a")![0]).toMatchObject({ peerGroup: "Construction", peers: 3, median: 20, position: "leader", percentile: 0 });
    expect(b.get("c")![0].position).toBe("laggard");
    expect(b.get("d")![0]).toMatchObject({ peerGroup: "portfolio", peers: 4, percentile: 1 });
  });

  it("does not compare revenue intensity across currencies", () => {
    const rows = [row("a", 10), row("b", 20), row("c", 30, null, { revenueCurrency: "EUR" })];
    const b = benchmarkRows(rows);
    expect(b.has("c")).toBe(false);
    expect(b.has("a")).toBe(false);
  });

  it("summarizes the portfolio with an emissions-weighted quality score", () => {
    const t = portfolioTotals([
      row("a", 1, null, { totalMarketT: 300, qualityScore: 2, signoff: "approved" }),
      row("b", 1, null, { totalMarketT: 100, qualityScore: 4, signoff: "submitted", clientId: "c-a" }),
      row("c", 1, null, { totalMarketT: 0, entryCount: 0 }),
    ]);
    expect(t).toMatchObject({ inventories: 3, clients: 2, totalMarketT: 400, approved: 1, awaitingApproval: 1, empty: 1 });
    expect(t.qualityScore).toBeCloseTo(2.5);
  });
});

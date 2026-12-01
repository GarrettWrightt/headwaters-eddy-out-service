/**
 * Portfolio benchmarking across a consultant's clients. Each inventory's
 * intensity is placed against its peers: the same industry when at least
 * MIN_PEERS inventories share it, otherwise the whole portfolio. Peers stay
 * inside one organization; no data crosses organizations.
 */
export const MIN_PEERS = 3;

export interface PortfolioRow {
  projectId: string;
  projectName: string;
  clientId: string | null;
  clientName: string | null;
  industry: string | null;
  periodEnd: string;
  totalMarketT: number;
  totalLocationT: number;
  scope1T: number;
  scope2MarketT: number;
  scope3T: number;
  entryCount: number;
  qualityScore: number | null;
  qualityGrade: string | null;
  verifiedShare: number;
  readiness: Record<string, number>;
  signoff: "draft" | "submitted" | "approved";
  /** tCO2e (market-based) per million of revenue. */
  perRevenueM: number | null;
  revenueCurrency: string | null;
  perEmployee: number | null;
}

export interface Benchmark {
  metric: "perRevenueM" | "perEmployee";
  peerGroup: string;   // industry name or "portfolio"
  peers: number;
  median: number;
  p25: number;
  p75: number;
  /** 0 = lowest intensity among peers, 1 = highest. */
  percentile: number;
  position: "leader" | "middle" | "laggard";
}

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const norm = (s: string | null) => (s ?? "").trim().toLowerCase();

export function benchmarkRows(rows: PortfolioRow[]): Map<string, Benchmark[]> {
  const out = new Map<string, Benchmark[]>();
  for (const metric of ["perRevenueM", "perEmployee"] as const) {
    for (const row of rows) {
      const value = row[metric];
      if (value == null || !Number.isFinite(value)) continue;
      // Revenue intensities only compare within one currency.
      const comparable = rows.filter((r) => r[metric] != null && Number.isFinite(r[metric]!) && (metric !== "perRevenueM" || r.revenueCurrency === row.revenueCurrency));
      const sameIndustry = row.industry ? comparable.filter((r) => norm(r.industry) === norm(row.industry)) : [];
      const group = sameIndustry.length >= MIN_PEERS ? sameIndustry : comparable;
      if (group.length < MIN_PEERS) continue;
      const values = group.map((r) => r[metric]!).sort((a, b) => a - b);
      const below = values.filter((v) => v < value).length;
      const equal = values.filter((v) => v === value).length;
      const percentile = values.length > 1 ? (below + (equal - 1) / 2) / (values.length - 1) : 0.5;
      const p25 = quantile(values, 0.25);
      const p75 = quantile(values, 0.75);
      const b: Benchmark = {
        metric,
        peerGroup: group === sameIndustry ? row.industry! : "portfolio",
        peers: group.length,
        median: quantile(values, 0.5),
        p25,
        p75,
        percentile,
        position: value <= p25 ? "leader" : value >= p75 ? "laggard" : "middle",
      };
      out.set(row.projectId, [...(out.get(row.projectId) ?? []), b]);
    }
  }
  return out;
}

export function portfolioTotals(rows: PortfolioRow[]) {
  const scored = rows.filter((r) => r.qualityScore != null && r.totalMarketT > 0);
  const weight = scored.reduce((s, r) => s + r.totalMarketT, 0);
  return {
    inventories: rows.length,
    clients: new Set(rows.map((r) => r.clientId).filter(Boolean)).size,
    totalMarketT: rows.reduce((s, r) => s + r.totalMarketT, 0),
    approved: rows.filter((r) => r.signoff === "approved").length,
    awaitingApproval: rows.filter((r) => r.signoff === "submitted").length,
    empty: rows.filter((r) => r.entryCount === 0).length,
    qualityScore: weight > 0 ? scored.reduce((s, r) => s + r.qualityScore! * r.totalMarketT, 0) / weight : null,
  };
}

/**
 * Inventory uncertainty, GHG Protocol / IPCC Approach 1 (error propagation).
 *
 * Each entry has a 95% confidence half-width U_i (percent). It uses the
 * entry's recorded uncertaintyPct when set; otherwise a default from its data
 * quality score. Sources are treated as independent and combined in
 * quadrature: U_total = sqrt(Σ (U_i · E_i)²) / Σ E_i.
 *
 * Independence understates uncertainty when many entries share one factor,
 * so the defaults are deliberately conservative.
 */
export const DEFAULT_UNCERTAINTY_BY_SCORE: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 5, 2: 10, 3: 20, 4: 35, 5: 50 };

// GHG Protocol uncertainty tool ratings for a ±percentage at 95% confidence.
export function uncertaintyRating(pct: number): "High" | "Good" | "Fair" | "Poor" {
  return pct <= 5 ? "High" : pct <= 15 ? "Good" : pct <= 30 ? "Fair" : "Poor";
}

export interface UncertainEntry { id: string; scope: number; totalCo2e: number | null; uncertaintyPct: number | null; description?: string }
export interface InventoryUncertainty {
  totalT: number;
  pct: number | null;          // ± percent, 95% confidence
  lowT: number;
  highT: number;
  rating: ReturnType<typeof uncertaintyRating> | null;
  byScope: Record<1 | 2 | 3, { totalT: number; pct: number | null }>;
  /** Entries that contribute most to the combined uncertainty (variance share). */
  drivers: Array<{ id: string; description: string | null; pct: number; varianceShare: number; usedDefault: boolean }>;
}

export function combineUncertainty(entries: UncertainEntry[], scoreOf: (id: string) => 1 | 2 | 3 | 4 | 5 | undefined): InventoryUncertainty {
  const rows = entries
    .map((e) => {
      const kg = Math.max(0, Number(e.totalCo2e ?? 0));
      const recorded = e.uncertaintyPct != null && Number.isFinite(Number(e.uncertaintyPct)) && Number(e.uncertaintyPct) >= 0;
      const pct = recorded ? Number(e.uncertaintyPct) : DEFAULT_UNCERTAINTY_BY_SCORE[scoreOf(e.id) ?? 5];
      return { id: e.id, description: e.description ?? null, scope: e.scope, kg, pct, usedDefault: !recorded, variance: Math.pow((pct / 100) * kg, 2) };
    })
    .filter((r) => r.kg > 0);
  const combine = (subset: typeof rows) => {
    const total = subset.reduce((s, r) => s + r.kg, 0);
    if (total <= 0) return { totalT: 0, pct: null as number | null };
    return { totalT: total / 1000, pct: (Math.sqrt(subset.reduce((s, r) => s + r.variance, 0)) / total) * 100 };
  };
  const all = combine(rows);
  const variance = rows.reduce((s, r) => s + r.variance, 0);
  const half = all.pct != null ? all.totalT * (all.pct / 100) : 0;
  return {
    totalT: all.totalT,
    pct: all.pct,
    lowT: Math.max(0, all.totalT - half),
    highT: all.totalT + half,
    rating: all.pct != null ? uncertaintyRating(all.pct) : null,
    byScope: { 1: combine(rows.filter((r) => r.scope === 1)), 2: combine(rows.filter((r) => r.scope === 2)), 3: combine(rows.filter((r) => r.scope === 3)) },
    drivers: [...rows].sort((a, b) => b.variance - a.variance).slice(0, 5)
      .map((r) => ({ id: r.id, description: r.description, pct: r.pct, varianceShare: variance > 0 ? r.variance / variance : 0, usedDefault: r.usedDefault })),
  };
}

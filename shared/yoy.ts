/**
 * Year-over-year comparison of two inventories.
 *
 * Entries are grouped into sources (scope, category, normalized description,
 * unit). For a source in both years the change splits exactly into
 *   activity effect = (A1 - A0) × f0      (more or less activity at last year's factor)
 *   factor effect   = (f1 - f0) × A1      (a different emission factor, e.g. a cleaner grid)
 * where f = emissions / activity. Sources in one year only are "new" or "removed".
 */
export interface YoyEntry {
  scope: number;
  scopeCategory: string | null;
  description: string;
  activityData: number | null;
  activityUnit: string | null;
  totalCo2e: number | null; // kg
}

export interface SourceChange {
  key: string;
  label: string;
  scope: number;
  scopeCategory: string | null;
  unit: string | null;
  kind: "both" | "new" | "removed";
  previousT: number;
  currentT: number;
  deltaT: number;
  previousActivity: number | null;
  currentActivity: number | null;
  activityEffectT: number | null;
  factorEffectT: number | null;
  /** Change that cannot be split (units differ, or zero activity). */
  unexplainedT: number | null;
  activityChangePct: number | null;
  factorChangePct: number | null;
}

export interface YoyComparison {
  previousTotalT: number;
  currentTotalT: number;
  deltaT: number;
  deltaPct: number | null;
  byScope: Array<{ scope: number; previousT: number; currentT: number; deltaT: number }>;
  effects: { activityT: number; factorT: number; newSourcesT: number; removedSourcesT: number; unexplainedT: number };
  sources: SourceChange[];
  highlights: string[];
}

const MONTHS = /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?|q[1-4]|fy)\b/g;

export function normalizeDescription(s: string): string {
  return s.toLowerCase()
    .replace(/\((spend-based|supplier-specific|estimated?)\)/g, "")
    .replace(MONTHS, "")
    .replace(/\b(19|20)\d{2}\b/g, "")
    .replace(/[^a-z]+/g, " ")
    .trim();
}

const normUnit = (u: string | null) => (u ?? "").trim().toLowerCase();
const T = (kg: number | null) => (kg ?? 0) / 1000;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

interface Group { key: string; label: string; scope: number; scopeCategory: string | null; unit: string | null; activity: number | null; t: number }

function groupEntries(entries: YoyEntry[]): Map<string, Group> {
  const map = new Map<string, Group>();
  for (const e of entries) {
    const desc = normalizeDescription(e.description) || "unnamed";
    const key = `${e.scope}|${e.scopeCategory ?? ""}|${desc}|${normUnit(e.activityUnit)}`;
    const g = map.get(key) ?? { key, label: e.description.replace(/\s*\((spend-based|supplier-specific)\)\s*$/i, ""), scope: e.scope, scopeCategory: e.scopeCategory, unit: e.activityUnit, activity: 0, t: 0 };
    g.t += T(e.totalCo2e);
    g.activity = g.activity == null || e.activityData == null ? null : g.activity + Number(e.activityData);
    map.set(key, g);
  }
  return map;
}

function change(prev: Group | undefined, cur: Group | undefined): SourceChange {
  const base = cur ?? prev!;
  const previousT = prev?.t ?? 0;
  const currentT = cur?.t ?? 0;
  const deltaT = currentT - previousT;
  const out: SourceChange = {
    key: base.key, label: base.label, scope: base.scope, scopeCategory: base.scopeCategory, unit: base.unit,
    kind: prev && cur ? "both" : cur ? "new" : "removed",
    previousT: r3(previousT), currentT: r3(currentT), deltaT: r3(deltaT),
    previousActivity: prev?.activity ?? null, currentActivity: cur?.activity ?? null,
    activityEffectT: null, factorEffectT: null, unexplainedT: null, activityChangePct: null, factorChangePct: null,
  };
  if (!prev || !cur) return out;
  const a0 = prev.activity, a1 = cur.activity;
  const sameUnit = normUnit(prev.unit) === normUnit(cur.unit);
  if (!sameUnit || a0 == null || a1 == null || a0 <= 0 || a1 <= 0) {
    out.unexplainedT = r3(deltaT);
    return out;
  }
  const f0 = previousT / a0, f1 = currentT / a1;
  out.activityEffectT = r3((a1 - a0) * f0);
  out.factorEffectT = r3(deltaT - (a1 - a0) * f0); // equals (f1 - f0) × a1, kept exact
  out.activityChangePct = ((a1 - a0) / a0) * 100;
  out.factorChangePct = f0 > 0 ? ((f1 - f0) / f0) * 100 : null;
  return out;
}

export function compareInventories(previous: YoyEntry[], current: YoyEntry[]): YoyComparison {
  const p = groupEntries(previous);
  const c = groupEntries(current);

  // Pair leftovers that differ only in description when each side has exactly one
  // unmatched source in the same scope, category and unit (e.g. a renamed meter).
  const unmatched = (a: Map<string, Group>, b: Map<string, Group>) => [...a.values()].filter((g) => !b.has(g.key));
  const bucket = (g: Group) => `${g.scope}|${g.scopeCategory ?? ""}|${normUnit(g.unit)}`;
  const pairs: Array<[Group, Group]> = [];
  let pu = unmatched(p, c), cu = unmatched(c, p);
  // First: the same source reported in a different unit (e.g. therms → kWh).
  const noUnit = (g: Group) => g.key.slice(0, g.key.lastIndexOf("|"));
  for (const a of pu) {
    const matches = cu.filter((b) => noUnit(b) === noUnit(a));
    if (matches.length === 1 && pu.filter((x) => noUnit(x) === noUnit(a)).length === 1) pairs.push([a, matches[0]]);
  }
  const used = new Set(pairs.flatMap(([a, b]) => [a.key + "#p", b.key + "#c"]));
  pu = pu.filter((g) => !used.has(g.key + "#p"));
  cu = cu.filter((g) => !used.has(g.key + "#c"));
  for (const b of new Set(pu.map(bucket))) {
    const ps = pu.filter((g) => bucket(g) === b), cs = cu.filter((g) => bucket(g) === b);
    if (ps.length === 1 && cs.length === 1) pairs.push([ps[0], cs[0]]);
  }
  const paired = new Set(pairs.flatMap(([a, b]) => [`p:${a.key}`, `c:${b.key}`]));

  const sources: SourceChange[] = [];
  for (const [key, g] of c) if (p.has(key)) sources.push(change(p.get(key), g));
  for (const [a, b] of pairs) sources.push({ ...change(a, b), label: b.label === a.label ? b.label : `${b.label} (was ${a.label})` });
  for (const [key, g] of c) if (!p.has(key) && !paired.has(`c:${key}`)) sources.push(change(undefined, g));
  for (const [key, g] of p) if (!c.has(key) && !paired.has(`p:${key}`)) sources.push(change(g, undefined));
  sources.sort((a, b) => Math.abs(b.deltaT) - Math.abs(a.deltaT));

  const sum = (f: (s: SourceChange) => number) => r3(sources.reduce((acc, s) => acc + f(s), 0));
  const previousTotalT = r3([...p.values()].reduce((s, g) => s + g.t, 0));
  const currentTotalT = r3([...c.values()].reduce((s, g) => s + g.t, 0));
  const deltaT = r3(currentTotalT - previousTotalT);
  const effects = {
    activityT: sum((s) => s.activityEffectT ?? 0),
    factorT: sum((s) => s.factorEffectT ?? 0),
    newSourcesT: sum((s) => (s.kind === "new" ? s.deltaT : 0)),
    removedSourcesT: sum((s) => (s.kind === "removed" ? s.deltaT : 0)),
    unexplainedT: sum((s) => s.unexplainedT ?? 0),
  };
  const byScope = [1, 2, 3].map((scope) => {
    const prevT = r3([...p.values()].filter((g) => g.scope === scope).reduce((s, g) => s + g.t, 0));
    const curT = r3([...c.values()].filter((g) => g.scope === scope).reduce((s, g) => s + g.t, 0));
    return { scope, previousT: prevT, currentT: curT, deltaT: r3(curT - prevT) };
  });

  return {
    previousTotalT, currentTotalT, deltaT,
    deltaPct: previousTotalT > 0 ? (deltaT / previousTotalT) * 100 : null,
    byScope, effects, sources,
    highlights: highlights(sources, deltaT, previousTotalT, effects),
  };
}

const fmt = (t: number) => `${t > 0 ? "+" : ""}${Math.abs(t) < 10 ? t.toFixed(2) : t.toFixed(0)} t`;

function highlights(sources: SourceChange[], deltaT: number, prevT: number, e: YoyComparison["effects"]): string[] {
  const out: string[] = [];
  if (prevT > 0) out.push(`Total emissions ${deltaT >= 0 ? "rose" : "fell"} ${Math.abs((deltaT / prevT) * 100).toFixed(1)}% (${fmt(deltaT)}).`);
  const hasA = Math.abs(e.activityT) >= 0.005, hasF = Math.abs(e.factorT) >= 0.005;
  if (hasA && hasF) out.push(`Changes in activity account for ${fmt(e.activityT)} and changes in emission factors for ${fmt(e.factorT)}.`);
  else if (hasA) out.push(`Changes in activity account for ${fmt(e.activityT)}; emission factors for matching sources did not change.`);
  else if (hasF) out.push(`Changes in emission factors account for ${fmt(e.factorT)}; activity for matching sources was flat.`);
  if (e.newSourcesT) out.push(`New sources add ${fmt(e.newSourcesT)}; check whether they reflect real growth or a wider boundary, which can trigger a base-year recalculation.`);
  if (e.removedSourcesT) out.push(`Sources missing this year remove ${fmt(e.removedSourcesT)}; confirm they ended rather than went unreported.`);
  for (const s of sources.filter((x) => x.kind === "both").slice(0, 3)) {
    if (s.activityChangePct == null || Math.abs(s.deltaT) < 0.001) continue;
    const main = Math.abs(s.activityEffectT ?? 0) >= Math.abs(s.factorEffectT ?? 0) ? `activity ${s.activityChangePct >= 0 ? "up" : "down"} ${Math.abs(s.activityChangePct).toFixed(0)}%` : `emission factor ${(s.factorChangePct ?? 0) >= 0 ? "up" : "down"} ${Math.abs(s.factorChangePct ?? 0).toFixed(0)}%`;
    out.push(`${s.label}: ${fmt(s.deltaT)}, mainly ${main}.`);
  }
  return out;
}

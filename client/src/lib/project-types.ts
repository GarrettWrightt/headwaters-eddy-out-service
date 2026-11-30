export interface ProjectType {
  id: string;
  name: string;
  keywords: string[];
  blurb: string;
}

export const PROJECT_TYPES: ProjectType[] = [
  {
    id: "ghg_full",
    name: "Full GHG Inventory (Scope 1, 2 & 3)",
    keywords: ["ghg", "greenhouse", "full", "inventory", "complete", "all scopes", "footprint", "standard", "corporate"],
    blurb: "Complete corporate footprint across all three scopes, GHG Protocol aligned.",
  },
  {
    id: "scope3",
    name: "Scope 3 / Value Chain Tracking",
    keywords: ["scope 3", "scope three", "value chain", "supply chain", "supplier", "upstream", "downstream", "indirect", "category"],
    blurb: "Deep tracking across all 15 Scope 3 categories with supplier engagement.",
  },
  {
    id: "comparative",
    name: "Comparative Analysis / Benchmarking",
    keywords: ["comparative", "comparison", "compare", "benchmark", "peer", "industry", "trend", "year over year", "period", "site"],
    blurb: "Compare performance across periods, sites, products, or against industry peers.",
  },
  {
    id: "transport",
    name: "Transportation & Logistics",
    keywords: ["transport", "transportation", "logistics", "fleet", "shipping", "freight", "distribution", "travel", "mobility", "vehicle"],
    blurb: "Mode-specific emissions for fleet, freight, business travel, and distribution.",
  },
  {
    id: "renewable",
    name: "Renewable Energy Calculation",
    keywords: ["renewable", "solar", "wind", "energy", "rec", "ppa", "clean energy", "electricity", "grid", "offset energy", "certificate"],
    blurb: "Model renewable procurement, RECs, PPAs, and avoided emissions.",
  },
  {
    id: "scenario",
    name: "Scenario & Decarbonization Planning",
    keywords: ["scenario", "what if", "decarbonization", "reduction", "target", "sbti", "net zero", "pathway", "forecast", "projection", "planning"],
    blurb: "Model reduction pathways, science-based targets, and what-if scenarios.",
  },
  {
    id: "compliance",
    name: "Regulatory / Disclosure Reporting",
    keywords: ["compliance", "csrd", "esrs", "sb 253", "sb253", "cdp", "tcfd", "issb", "disclosure", "regulatory", "audit", "report", "california", "persefoni"],
    blurb: "Audit-ready output for CSRD, CA SB-253, CDP, ISSB, TCFD, and similar frameworks.",
  },
];

function levenshtein(a: string, b: string): number {
  const m: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return m[a.length][b.length];
}

export function scoreMatch(input: string, type: ProjectType): number {
  const q = input.toLowerCase().trim();
  if (!q) return 0;
  let score = 0;
  const haystack = [type.name.toLowerCase(), ...type.keywords].join(" ");

  for (const kw of type.keywords) {
    if (q.includes(kw) || kw.includes(q)) score += kw.length >= 4 ? 5 : 3;
  }
  const qTokens = q.split(/\s+/);
  for (const t of qTokens) {
    if (t.length < 3) continue;
    if (haystack.includes(t)) score += 2;
    for (const kw of type.keywords) {
      if (Math.abs(kw.length - t.length) <= 2 && levenshtein(t, kw) <= 2) score += 2;
    }
  }
  return score;
}

export function rankTypes(query: string): (ProjectType & { score: number })[] {
  if (!query.trim()) return [];
  return PROJECT_TYPES
    .map((t) => ({ ...t, score: scoreMatch(query, t) }))
    .filter((t) => t.score > 0)
    .sort((a, b) => b.score - a.score);
}

export function getProjectTypeById(id: string): ProjectType | undefined {
  return PROJECT_TYPES.find((t) => t.id === id);
}

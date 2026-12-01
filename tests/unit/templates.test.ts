import { describe, it, expect } from "vitest";
import { BUILTIN_TEMPLATES, templatePayloadSchema } from "../../shared/templates";
import { boundaryTargets } from "../../shared/inventory-boundary";
import { scopeCategories } from "../../shared/schema";
import { actionCategories } from "../../shared/macc";

const keys = new Set([1, 2, 3].flatMap((s) => scopeCategories[s as 1 | 2 | 3].map((c) => c.key)));

describe("built-in templates", () => {
  it.each(BUILTIN_TEMPLATES.map((t) => [t.name, t] as const))("%s is valid and uses real keys", (_n, t) => {
    expect(templatePayloadSchema.safeParse(t.payload).success).toBe(true);
    for (const b of t.payload.boundary) expect(boundaryTargets.some((x) => x.key === b.target), b.target).toBe(true);
    for (const d of t.payload.dataTasks) if (d.scopeCategory) expect(keys.has(d.scopeCategory), d.scopeCategory).toBe(true);
    for (const a of t.payload.reductionActions) expect(a.category in actionCategories, a.category).toBe(true);
  });
});

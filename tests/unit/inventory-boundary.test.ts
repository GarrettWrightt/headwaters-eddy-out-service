import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Project, EmissionEntry } from "@shared/schema";
import { boundaryDecisionSchema, boundaryTargets, boundaryReportLines, effectiveBoundary, type InventoryBoundary } from "@shared/inventory-boundary";
import { buildValidationFindings } from "../../client/src/lib/validation-findings";
import { BoundaryReport } from "../../client/src/components/boundary-report";
import InventoryBoundaryPanel from "../../client/src/components/inventory-boundary-panel";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const decision = (status: "applicable" | "not_relevant" | "excluded" | "awaiting_assessment", reason = "Management reviewed the reporting boundary") =>
  ({ status, reason, updatedAt: "2026-11-24T00:00:00Z", updatedBy: "editor" });
function findings(boundary: InventoryBoundary, entries: EmissionEntry[] = []) {
  return buildValidationFindings({ projects: [{ id: "p", inventoryBoundary: boundary } as Project],
    entries, factorState: "loading", reports: new Map() });
}

describe("Inventory boundary decisions", () => {
  it("supports each scope and every category without conflating scopes", () => {
    expect(boundaryTargets.filter(t => !t.category)).toHaveLength(3);
    expect(boundaryTargets.filter(t => t.scope === 3 && t.category)).toHaveLength(15);
    expect(new Set(boundaryTargets.map(t => t.key)).size).toBe(boundaryTargets.length);
    for (const t of boundaryTargets) {
      expect(boundaryDecisionSchema.safeParse({ target: t.key, status: "applicable", reason: "Relevant operations" }).success).toBe(true);
    }
  });
  it.each(["applicable", "not_relevant", "excluded", "awaiting_assessment"])("requires a rationale for %s", status => {
    expect(boundaryDecisionSchema.safeParse({ target: "scope:1", status, reason: "  " }).success).toBe(false);
    expect(boundaryDecisionSchema.parse({ target: "scope:1", status, reason: "  No boilers  " }).reason).toBe("No boilers");
  });
  it("rejects unknown targets, wrong scope/category combinations, statuses, metadata and long reasons", () => {
    const good = { target: "scope:1", status: "excluded", reason: "Review basis" };
    for (const patch of [{ target: "scope:4" }, { target: "category:1:cat1_purchased_goods" }, { status: "compliant" },
      { reason: "x".repeat(2001) }, { updatedBy: "someone-else" }]) {
      expect(boundaryDecisionSchema.safeParse({ ...good, ...patch }).success).toBe(false);
    }
  });
  it("inherits scope decisions but lets explicit category decisions take precedence", () => {
    const boundary = { "scope:3": decision("excluded"), "category:3:cat1_purchased_goods": decision("applicable") };
    expect(effectiveBoundary(boundary, 3, "cat1_purchased_goods")?.status).toBe("applicable");
    expect(effectiveBoundary(boundary, 3, "cat2_capital_goods")?.status).toBe("excluded");
    expect(effectiveBoundary(boundary, 1)).toBeUndefined();
    expect(findings(boundary).some(f => f.id.startsWith("boundary-parent-") && f.group === "review")).toBe(true);
  });
  it("keeps unassessed and applicable missing data visible even in empty inventories", () => {
    expect(findings({})).toEqual([]);
    expect(findings({ "scope:1": decision("awaiting_assessment") })[0]).toMatchObject({ group: "coverage", entryIds: [] });
    expect(findings({ "category:3:cat6_business_travel": decision("applicable") })[0].title).toContain("no entries recorded");
  });
  it.each(["excluded", "not_relevant"] as const)("explains %s without presenting missing data as errors", status => {
    const result = findings({ "scope:2": decision(status, "No purchased energy") });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ group: "info", reason: "No purchased energy (0 recorded entries.)" });
  });
  it("does not suppress errors or mutate data in excluded scopes", () => {
    const entries = [{ id: "e", projectId: "p", scope: 1, scopeCategory: "mobile_combustion", totalCo2e: NaN } as EmissionEntry];
    const before = structuredClone(entries);
    const result = findings({ "scope:1": decision("excluded") }, entries);
    expect(result.some(f => f.group === "review" && f.id.startsWith("boundary-"))).toBe(true);
    expect(result.some(f => f.group === "error")).toBe(true);
    expect(result.some(f => f.id === "coverage-1-p")).toBe(false);
    expect(entries).toEqual(before);
  });
  it("preserves legacy neutral coverage for missing scopes, without requiring all categories", () => {
    const entries = [{ id: "e", projectId: "p", scope: 1, totalCo2e: 12, activityData: 1, activityUnit: "kWh" } as EmissionEntry];
    const result = findings({}, entries);
    expect(result.filter(f => f.group === "coverage").map(f => f.id)).toEqual(["coverage-2-p", "coverage-3-p"]);
  });
  it("explains exclusions in rendered reports without claiming compliance or hiding recorded totals", () => {
    const boundary = { "scope:3": decision("excluded", "Supplier data unavailable <pending>") };
    const html = renderToStaticMarkup(createElement(BoundaryReport, { boundary }));
    expect(html).toContain("Intentionally excluded");
    expect(html).toContain("Supplier data unavailable &lt;pending&gt;");
    expect(html).toContain("not automatic compliance or assurance");
    expect(html).toContain("All recorded entries remain");
    expect(boundaryReportLines({})[0]).toContain("No explicit reporting-boundary decisions");
  });
  it("keeps the default view calm: a per-scope summary with details behind a toggle", () => {
    const reason = "A detailed rationale ".repeat(60);
    const project = { id: "p", inventoryBoundary: { "scope:3": decision("not_relevant", reason) } } as Project;
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
      createElement(InventoryBoundaryPanel, { project, entries: [], canWrite: false })));
    // Summary line per scope, but the long rationale and category matrix stay hidden until asked for.
    expect(html).toContain("Not relevant");
    expect(html).toContain("View boundary decisions");
    expect(html).not.toContain(reason);
    expect(html).not.toContain("Investments");
  });
  it("renders all categories and full reasons in read-only mode without editing controls", () => {
    const reason = "A detailed rationale ".repeat(60);
    const project = { id: "p", inventoryBoundary: { "scope:3": decision("not_relevant", reason) } } as Project;
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
      createElement(InventoryBoundaryPanel, { project, entries: [], canWrite: false, defaultExpanded: true })));
    expect(html).toContain(reason);
    expect(html).toContain("Investments");
    expect(html).toContain("inherited");
    expect(html).not.toContain("Set decision");
    expect(html).not.toContain("Save decision");
    expect(html).not.toContain("<textarea");
  });
});

import { describe, it, expect } from "vitest";
import type { Project, EmissionEntry } from "@shared/schema";
import { verifyEntry, type ProjectVerificationReport } from "@shared/verification";
import { calculateWithCustomFactor } from "../../server/calculations";
import { buildInventoryWorkflow, buildSetupSteps, summarizeSetup, signoffReadiness, workflowLinks, findingHref, projectSelectionState } from "../../client/src/lib/inventory-workflow";

const project = { id: "p1", name: "Inventory", country: "US", reportingPeriodStart: "2026-01-01", reportingPeriodEnd: "2026-12-31" } as Project;
function entry(patch: Partial<EmissionEntry> = {}) {
  const calc = calculateWithCustomFactor(10, "kWh", 2, "Supplier factor");
  return { id: "e1", projectId: "p1", scope: 1, scopeCategory: "stationary_combustion", description: "Heating fuel",
    activityData: 10, activityUnit: "kWh", customEmissionFactor: 2, customFactorSource: "Supplier factor",
    totalCo2e: calc.co2e_kg, factorSnapshot: calc.factorSnapshot, calculationMethod: calc.calcMethod,
    dataQuality: "measured", verificationStatus: "unverified", ...patch } as EmissionEntry;
}
function report(entries: EmissionEntry[], evidenceCount = 1): ProjectVerificationReport {
  return { entries: entries.map(e => verifyEntry(e, { evidenceCount })), summary: {} } as ProjectVerificationReport;
}
function build(entries: EmissionEntry[] = [entry()], options: Partial<Parameters<typeof buildInventoryWorkflow>[0]> = {}) {
  return buildInventoryWorkflow({ project, entries, report: report(entries.filter(e => e.projectId === project.id)),
    entriesState: "success", checksState: "success", factorState: "success", factors: [], ...options });
}
describe("inventory workflow uses saved evidence, not page visits", () => {
  it("shows four stages with project-specific destinations", () => {
    const model = build();
    expect(model.stages.map(s => s.key)).toEqual(["collect", "review", "plan", "report"]);
    expect(model.stages[1].href).toBe("/data-validation?project=p1");
    expect(model.stages[2].href).toBe("/reduction-targets?project=p1");
    expect(model.stages[3].href).toBe("/reports?project=p1");
    expect(model.stages.every(s => !/\bcomplete\b/i.test(s.status))).toBe(true);
  });
  it("does not call an empty inventory zero emissions or a failed calculation", () => {
    const model = build([]);
    expect(model.totalKg).toBeNull();
    expect(model.stages[0].status).toBe("No entries yet");
    expect(model.stages[3].status).toBe("Preparation needed");
    expect(model.errors).toBe(0);
  });
  it("retains actual zero totals rather than treating them as missing", () => {
    const model = build([entry({ activityData: 0, totalCo2e: 0 })]);
    expect(model.totalKg).toBe(0);
    expect(model.reviews).toBeGreaterThan(0);
    expect(model.errors).toBe(0);
  });
  it.each([null, NaN, Infinity])("does not convert a missing or invalid total %s to zero", totalCo2e => {
    const model = build([entry({ totalCo2e })]);
    expect(model.totalKg).toBeNull();
    expect(model.errors).toBeGreaterThan(0);
  });
  it("preserves negative adjustments in the recorded total", () => {
    expect(build([entry({ totalCo2e: -10 })]).totalKg).toBe(-10);
  });
  it.each(["loading", "error"] as const)("does not reuse cached totals or certify checks while entries are %s", entriesState => {
    const model = build([entry()], { entriesState });
    expect(model.totalKg).toBeNull();
    expect(model.entriesKnown).toBe(false);
    expect(model.checksAvailable).toBe(false);
    expect(model.actions).toEqual([]);
  });
  it.each(["loading", "error"] as const)("does not give an all-clear while checks are %s", checksState => {
    const model = build([entry()], { checksState });
    expect(model.checksAvailable).toBe(false);
    expect(model.missingEvidence).toBeNull();
    expect(model.stages[3].status).toBe("Preparation needed");
  });
  it.each(["loading", "error"] as const)("does not mistake %s factor requests for missing factors", factorState => {
    const model = build([entry({ emissionFactorId: "unresolved", factorSnapshot: null, calculationMethod: null })], { factorState });
    expect(model.checksAvailable).toBe(false);
    expect(model.actions.some(f => f.id === "factor-e1")).toBe(false);
  });
  it("rejects a stale verification report after the entry list changes", () => {
    const model = build([entry(), entry({ id: "e2" })], { report: report([entry()]) });
    expect(model.checksAvailable).toBe(false);
    expect(model.missingEvidence).toBeNull();
  });
  it("never includes records or findings from another project", () => {
    const model = build([entry(), entry({ id: "foreign", projectId: "p2", totalCo2e: 999 })]);
    expect(model.records.map(e => e.id)).toEqual(["e1"]);
    expect(model.totalKg).toBe(20);
    expect(model.actions.every(f => f.projectId === "p1" && !f.entryIds.includes("foreign"))).toBe(true);
  });
  it("orders errors before review, evidence and coverage", () => {
    const records = [entry({ totalCo2e: 999 }), entry({ id: "e2", description: "Zero", activityData: 0, totalCo2e: 0 })];
    const model = build(records, { report: report(records, 0) });
    expect(model.actions[0].group).toBe("error");
    const review = model.actions.findIndex(f => f.group === "review");
    const evidence = model.actions.findIndex(f => f.id.startsWith("evidence-"));
    const coverage = model.actions.findIndex(f => f.group === "coverage");
    expect(review).toBeGreaterThan(0);
    expect(evidence).toBeGreaterThan(review);
    expect(coverage).toBeGreaterThan(evidence);
  });
  it("uses authoritative attached-document evidence instead of only a text reference", () => {
    const model = build([entry({ evidenceReference: null })]);
    expect(model.missingEvidence).toBe(0);
    expect(model.actions.some(f => f.id.startsWith("evidence-"))).toBe(false);
  });
  it("does not treat estimates as hard failures", () => {
    const model = build([entry({ dataQuality: "estimated" })]);
    expect(model.errors).toBe(0);
    expect(model.estimates).toBe(1);
    expect(model.actions.some(f => /^estimates-/.test(f.id))).toBe(false);
  });
  it("documents exclusions without dropping recorded emissions", () => {
    const inventoryBoundary = { "scope:1": { status: "excluded" as const, reason: "Reviewed boundary", updatedAt: "2026-01-01", updatedBy: "u1" } };
    const model = build([entry()], { project: { ...project, inventoryBoundary } });
    expect(model.totalKg).toBe(20);
    expect(model.boundaryLines.join(" ")).toContain("Reviewed boundary");
    expect(model.actions.find(f => f.id.startsWith("boundary-"))?.group).toBe("review");
  });
  it("uses the project's own country for existing feasibility guidance", () => {
    const model = build([entry()], { fallbackCountry: "Australia" });
    expect(model.assessment?.grid.label).toBe("United States");
    expect(model.assessment?.recommendations.length).toBeGreaterThan(0);
  });
  it("never alters saved entries or original factors when inspected", () => {
    const record = entry();
    const before = JSON.stringify(record);
    build([record]);
    expect(JSON.stringify(record)).toBe(before);
    expect(record.factorSnapshot?.source).toBe("Supplier factor");
  });
});
describe("buildSetupSteps derives the ordered setup path from saved data", () => {
  const rec = (scope: 1 | 2 | 3) => ({ id: `e${scope}`, projectId: "p1", scope } as EmissionEntry);
  function steps(patch: Partial<Parameters<typeof buildSetupSteps>[0]> = {}) {
    return buildSetupSteps({ project, records: [], entriesKnown: true, boundary: {}, checksAvailable: true, errors: 0, ...patch });
  }
  const byKey = (s: ReturnType<typeof steps>, key: string) => s.find(x => x.key === key)!;

  it("returns the six steps in order with project-scoped destinations", () => {
    const s = steps();
    expect(s.map(x => x.key)).toEqual(["company", "plan", "boundary", "collect", "verify", "report"]);
    expect(byKey(s, "plan").href).toBe("/data-planner?project=p1");
    expect(byKey(s, "boundary").href).toBe("/projects/p1/boundary");
    expect(byKey(s, "collect").href).toBe("/projects/p1");
    expect(byKey(s, "verify").href).toBe("/data-validation?project=p1");
    expect(byKey(s, "report").href).toBe("/reports?project=p1");
    expect(s.filter(x => x.required).map(x => x.key)).toEqual(["company", "plan", "boundary", "collect"]);
  });
  it("marks plan done once the boundary has any decision", () => {
    expect(byKey(steps({ boundary: {} }), "plan").status).toBe("todo");
    expect(byKey(steps({ boundary: { "scope:1": { status: "applicable" } } }), "plan").status).toBe("done");
  });
  it("marks company done only once a location is set", () => {
    expect(byKey(steps({ project: { ...project, country: "" } as Project }), "company").status).toBe("todo");
    expect(byKey(steps(), "company").status).toBe("done");
  });
  it("moves boundary from todo to attention to done as scopes are decided", () => {
    expect(byKey(steps({ boundary: {} }), "boundary").status).toBe("todo");
    expect(byKey(steps({ boundary: { "scope:1": { status: "applicable" } } }), "boundary").status).toBe("attention");
    const all = { "scope:1": { status: "applicable" }, "scope:2": { status: "applicable" }, "scope:3": { status: "not_relevant" } };
    expect(byKey(steps({ boundary: all }), "boundary").status).toBe("done");
  });
  it("counts a scope as decided from a category decision alone", () => {
    const b = { "category:3:cat1_purchased_goods": { status: "applicable" } };
    expect(byKey(steps({ boundary: b }), "boundary").detail).toContain("1 of 3");
  });
  it("shows collect loading until entries are known, then todo with none", () => {
    expect(byKey(steps({ entriesKnown: false }), "collect").status).toBe("loading");
    expect(byKey(steps({ records: [] }), "collect").status).toBe("todo");
  });
  it("marks collect done only when every applicable scope has an entry", () => {
    const allScopes = { "scope:1": { status: "applicable" }, "scope:2": { status: "applicable" }, "scope:3": { status: "applicable" } };
    expect(byKey(steps({ records: [rec(1)], boundary: allScopes }), "collect").status).toBe("attention");
    expect(byKey(steps({ records: [rec(1), rec(2), rec(3)], boundary: allScopes }), "collect").status).toBe("done");
  });
  it("does not require entries for a scope the boundary excludes", () => {
    const b = { "scope:1": { status: "applicable" }, "scope:2": { status: "applicable" }, "scope:3": { status: "not_relevant" } };
    expect(byKey(steps({ records: [rec(1), rec(2)], boundary: b }), "collect").status).toBe("done");
  });
  it("flags the data check when there are errors, and clears it otherwise", () => {
    expect(byKey(steps({ records: [rec(1)], errors: 2 }), "verify").status).toBe("attention");
    expect(byKey(steps({ records: [rec(1)], errors: 2 }), "verify").detail).toContain("2 to fix");
    expect(byKey(steps({ records: [rec(1)], errors: 0 }), "verify").status).toBe("done");
  });
  it("holds the data check in loading while checks are pending for saved entries", () => {
    expect(byKey(steps({ records: [rec(1)], checksAvailable: false }), "verify").status).toBe("loading");
  });
  it("marks report done once the inventory is locked", () => {
    expect(byKey(steps({ project: { ...project, lockedAt: new Date() } as Project }), "report").status).toBe("done");
    expect(byKey(steps({ project: { ...project, lockedAt: new Date() } as Project }), "report").detail).toBe("Signed off");
  });
});
describe("summarizeSetup counts done steps for progress", () => {
  const rec = (scope: 1 | 2 | 3) => ({ id: `e${scope}`, projectId: "p1", scope } as EmissionEntry);
  const allApplicable = { "scope:1": { status: "applicable" }, "scope:2": { status: "applicable" }, "scope:3": { status: "applicable" } };
  const steps = (patch: Partial<Parameters<typeof buildSetupSteps>[0]> = {}) =>
    buildSetupSteps({ project, records: [], entriesKnown: true, boundary: {}, checksAvailable: true, errors: 0, ...patch });

  it("reports nothing done for a brand-new inventory with no location", () => {
    const s = summarizeSetup(steps({ project: { ...project, country: "" } as Project }));
    expect(s.total).toBe(6);
    expect(s.done).toBe(0);
    expect(s.pct).toBe(0);
  });
  it("counts the location step alone", () => {
    const s = summarizeSetup(steps());
    expect(s.done).toBe(1);
    expect(s.pct).toBe(17);
  });
  it("reaches full progress only once the inventory is locked", () => {
    const base = { project: { ...project, lockedAt: new Date() } as Project, records: [rec(1), rec(2), rec(3)], boundary: allApplicable };
    expect(summarizeSetup(steps(base)).done).toBe(6);
    expect(summarizeSetup(steps(base)).pct).toBe(100);
  });
});
describe("signoffReadiness surfaces what to settle before sign-off", () => {
  const rec = (scope: 1 | 2 | 3) => ({ id: `e${scope}`, projectId: "p1", scope } as EmissionEntry);
  const allApplicable = { "scope:1": { status: "applicable" }, "scope:2": { status: "applicable" }, "scope:3": { status: "applicable" } };
  const steps = (patch: Partial<Parameters<typeof buildSetupSteps>[0]> = {}) =>
    buildSetupSteps({ project, records: [], entriesKnown: true, boundary: {}, checksAvailable: true, errors: 0, ...patch });

  it("leaves out the report step (sign-off is the report step)", () => {
    const r = signoffReadiness(steps());
    expect(r.items.map(i => i.key)).toEqual(["company", "plan", "boundary", "collect", "verify"]);
  });
  it("is not ready while the boundary and data are open", () => {
    const r = signoffReadiness(steps());
    expect(r.ready).toBe(false);
    expect(r.openCount).toBeGreaterThan(0);
    expect(r.items.find(i => i.key === "boundary")?.status).toBe("todo");
  });
  it("is ready once location, boundary, data and checks are all clear", () => {
    const r = signoffReadiness(steps({ records: [rec(1), rec(2), rec(3)], boundary: allApplicable, errors: 0 }));
    expect(r.ready).toBe(true);
    expect(r.openCount).toBe(0);
  });
  it("flags open data errors as not ready", () => {
    const r = signoffReadiness(steps({ records: [rec(1), rec(2), rec(3)], boundary: allApplicable, errors: 3 }));
    expect(r.ready).toBe(false);
    expect(r.items.find(i => i.key === "verify")?.status).toBe("attention");
  });
  it("does not count a still-loading step as open", () => {
    const r = signoffReadiness(steps({ entriesKnown: false }));
    expect(r.items.find(i => i.key === "collect")?.status).toBe("loading");
    expect(r.items.filter(i => i.status === "loading").every(i => i.status !== "attention" && i.status !== "todo")).toBe(true);
  });
});
describe("project context navigation", () => {
  it("encodes project IDs in every workflow destination", () => {
    expect(Object.values(workflowLinks("project/with space")).every(href => href.includes("project%2Fwith%20space"))).toBe(true);
  });
  it("opens exact saved entries, and anchors project-level findings", () => {
    const finding = { id: "f", projectId: "p1", group: "review" as const, title: "", reason: "", action: "", entryIds: ["entry/1"] };
    expect(findingHref(finding)).toBe("/projects/p1?entry=entry%2F1");
    expect(findingHref({ ...finding, entryIds: [] })).toBe("/data-validation?project=p1#finding-f");
  });
  it("keeps failed or unavailable requested projects distinct from an unselected portfolio", () => {
    expect(projectSelectionState("bad", [], "success")).toBe("unavailable");
    expect(projectSelectionState("p1", [project], "error")).toBe("error");
    expect(projectSelectionState("p1", [project], "loading")).toBe("loading");
    expect(projectSelectionState("p1", [project], "success")).toBe("ready");
    expect(projectSelectionState(null, [], "success")).toBe("none");
    expect(projectSelectionState("all", [], "success")).toBe("unavailable");
    expect(projectSelectionState("all", [], "success", true)).toBe("none");
  });
});

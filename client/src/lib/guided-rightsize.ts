import { effectiveBoundary, type InventoryBoundary } from "@shared/inventory-boundary";

/**
 * Right-sizing the guided questions from the saved inventory boundary.
 *
 * The boundary step is where you decide which scopes and categories apply.
 * Those decisions are the collection plan: guided only asks for what you have
 * not ruled out, in scope order 1 → 2 → 3. This replaces the old localStorage
 * handoff from the data planner, which is kept only as a fallback for a project
 * that has no boundary decisions yet.
 */

// The guided questions label employee commuting "cat7_employee_commuting",
// while the boundary and schema use "cat7_commuting". Map the known difference
// so a boundary decision on commuting still right-sizes the guided question.
const CATEGORY_ALIAS: Record<string, string> = { cat7_employee_commuting: "cat7_commuting" };

/** True once the project has recorded any boundary decision at all. */
export function boundaryHasDecisions(boundary: InventoryBoundary | null | undefined): boolean {
  return !!boundary && Object.keys(boundary).length > 0;
}

/**
 * Whether a guided question stays in the collection set. A question drops out
 * only when its boundary decision (its own category first, then the scope) is
 * "excluded" or "not relevant". Undecided, awaiting assessment or applicable
 * all keep the question, so the boundary never hides something you have not
 * actively ruled out.
 */
export function guidedCategoryInScope(
  boundary: InventoryBoundary | null | undefined,
  scope: number,
  scopeCategory: string,
): boolean {
  const category = CATEGORY_ALIAS[scopeCategory] ?? scopeCategory;
  const decision = effectiveBoundary(boundary, scope, category);
  return !(decision?.status === "excluded" || decision?.status === "not_relevant");
}

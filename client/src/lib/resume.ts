/**
 * "Pick up where you left off." Remembers the last real work location (a project
 * page or a workflow tool tied to a project) so the app can offer a one-click
 * return from anywhere. This lives in the browser only (localStorage): it is a
 * per-device convenience, never authoritative state, so every read and write is
 * guarded and the app works the same when it is missing.
 */
export interface ResumePoint {
  loc: string;         // full path + search, e.g. "/projects/abc/walkthrough"
  projectId?: string;  // the inventory this location belongs to, when known
  label: string;       // plain "where you were", e.g. "Adding your data"
  at: number;          // epoch ms, when we last saw you here
}

const KEY = "hw.resume.v1";
const CHANGE_EVENT = "hw-resume-change";

interface RouteDef {
  test: RegExp;
  label: string;
  projectFrom: "path" | "query" | null;
}

// Only pages that represent actual inventory work are worth resuming. Order
// matters: the specific project sub-pages come before the generic project page,
// so the first match wins. Navigation pages (dashboard, inbox, settings) are
// left out on purpose — returning to them is not "where you left off".
const ROUTES: RouteDef[] = [
  { test: /^\/projects\/([^/?]+)\/walkthrough/, label: "Adding your data", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/boundary/, label: "Your boundary", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/scope3-screening/, label: "Scope 3 screening", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/data-collection/, label: "Data collection tasks", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/category-3/, label: "Category 3 (fuel & energy)", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/disclosures/, label: "Disclosures", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/compare/, label: "Year-over-year comparison", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/reduction-plan/, label: "Reduction plan", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/ghg-report/, label: "The GHG report", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/suppliers/, label: "Supplier requests", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/audit-document/, label: "Audit document", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)\/dashboard/, label: "The project dashboard", projectFrom: "path" },
  { test: /^\/projects\/([^/?]+)(?:$|\?)/, label: "Your inventory", projectFrom: "path" },
  { test: /^\/data-planner(?:\/|$|\?)/, label: "Your data plan", projectFrom: "query" },
  { test: /^\/guided(?:\/|$|\?)/, label: "Guided setup", projectFrom: "query" },
  { test: /^\/import(?:\/|$|\?)/, label: "Data import", projectFrom: "query" },
  { test: /^\/data-validation(?:\/|$|\?)/, label: "The data check", projectFrom: "query" },
  { test: /^\/reduction-targets(?:\/|$|\?)/, label: "Reduction targets", projectFrom: "query" },
];

function classify(loc: string): { label: string; projectId?: string } | null {
  const search = loc.includes("?") ? loc.slice(loc.indexOf("?") + 1) : "";
  for (const r of ROUTES) {
    const m = loc.match(r.test);
    if (!m) continue;
    let projectId: string | undefined;
    if (r.projectFrom === "path" && m[1]) {
      try { projectId = decodeURIComponent(m[1]); } catch { projectId = m[1]; }
    } else if (r.projectFrom === "query") {
      projectId = new URLSearchParams(search).get("project") ?? undefined;
    }
    return { label: r.label, projectId };
  }
  return null;
}

/** True when a path is one we would offer to resume. */
export function isResumable(loc: string): boolean {
  return classify(loc) !== null;
}

/** Record the current work location, if it is one worth returning to. */
export function recordResumePoint(loc: string): void {
  const c = classify(loc);
  if (!c) return;
  try {
    const point: ResumePoint = { loc, projectId: c.projectId, label: c.label, at: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(point));
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    /* storage blocked or full; resume is optional, so ignore */
  }
}

/** Read the last recorded work location, or null if there is none. */
export function readResumePoint(): ResumePoint | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as unknown;
    if (p && typeof p === "object" && typeof (p as ResumePoint).loc === "string" && typeof (p as ResumePoint).label === "string") {
      return p as ResumePoint;
    }
  } catch {
    /* unreadable or malformed; treat as none */
  }
  return null;
}

/** Forget the saved location (used when the user dismisses the resume card). */
export function clearResumePoint(): void {
  try {
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    /* ignore */
  }
}

export const RESUME_CHANGE_EVENT = CHANGE_EVENT;

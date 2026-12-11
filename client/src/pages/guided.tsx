import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { Loader2 } from "lucide-react";
import type { Project } from "@shared/schema";

/**
 * Guided setup is now a single conversational path: the per-project
 * walkthrough that runs right after data collection. This route used to be a
 * second, parallel setup wizard. It now forwards into the one path so older
 * links, bookmarks and in-app buttons still land in the right place:
 *   - /guided?project=ID  → that project's walkthrough (keeping ?scope)
 *   - /guided with exactly one project → that project's walkthrough
 *   - otherwise            → the data collection planner, which starts the flow
 */
export default function Guided() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const requestedProject = params.get("project");
  const scope = params.get("scope");
  const { data: projects, isSuccess } = useQuery<Project[]>({ queryKey: ["/api/projects"] });

  useEffect(() => {
    if (requestedProject) {
      navigate(`/projects/${requestedProject}/walkthrough${scope ? `?scope=${scope}` : ""}`, { replace: true });
      return;
    }
    if (!isSuccess) return;
    if (projects && projects.length === 1) {
      navigate(`/projects/${projects[0].id}/walkthrough`, { replace: true });
      return;
    }
    navigate("/data-planner", { replace: true });
  }, [requestedProject, scope, isSuccess, projects, navigate]);

  return (
    <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground" data-testid="guided-redirect">
      <Loader2 className="h-4 w-4 animate-spin" /> Opening your guided setup…
    </div>
  );
}

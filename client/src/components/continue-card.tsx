import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { History, ArrowRight, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useResumePoint } from "@/hooks/use-resume";
import type { Project } from "@shared/schema";

function timeAgo(at: number): string {
  const s = Math.max(0, Math.floor((Date.now() - at) / 1000));
  if (s < 90) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

/**
 * "Pick up where you left off." Shows the last inventory page you were working
 * on with a one-click return. It reads the saved resume point (browser-local)
 * and names the project from the projects already in cache, so it adds no new
 * request. It renders nothing when there is nothing to resume or you are already
 * there, so a brand-new user never sees an empty prompt.
 */
export function ContinueCard() {
  const { point, isHere, clear } = useResumePoint();
  const { data: projects } = useQuery<Project[]>({ queryKey: ["/api/projects"] });

  if (!point || isHere) return null;
  const project = point.projectId ? projects?.find((p) => p.id === point.projectId) : undefined;
  // If the saved location belongs to a project that no longer exists, drop it
  // quietly rather than offering a dead link.
  if (point.projectId && projects && !project) return null;

  return (
    <Card className="border-primary/30 bg-primary/5" data-testid="card-continue">
      <CardContent className="flex flex-wrap items-center gap-4 p-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/15 shrink-0">
          <History className="h-5 w-5 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Pick up where you left off</p>
          <p className="text-xs text-muted-foreground truncate" data-testid="text-continue-detail">
            {point.label}
            {project ? ` · ${project.name}` : ""}
            {" · "}{timeAgo(point.at)}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button asChild size="sm" className="gap-1" data-testid="button-continue">
            <Link href={point.loc}>Continue <ArrowRight className="h-3.5 w-3.5" /></Link>
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={clear} title="Dismiss" data-testid="button-continue-dismiss">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

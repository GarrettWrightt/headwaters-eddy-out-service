import React, { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, Check, ChevronDown, CircleHelp, Loader2, Save } from "lucide-react";
import { scopeCategories, type EmissionEntry, type Project } from "@shared/schema";
import {
  boundaryDisclaimer,
  boundaryStatuses,
  boundaryTargets,
  effectiveBoundary,
  type BoundaryDecision,
} from "@shared/inventory-boundary";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type Props = { project: Project; entries: EmissionEntry[]; canWrite: boolean; defaultExpanded?: boolean };
type Draft = { status: BoundaryDecision["status"] | ""; reason: string };

const statusTone: Record<BoundaryDecision["status"], string> = {
  applicable: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
  not_relevant: "border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300",
  excluded: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
  awaiting_assessment: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300",
};

// Summary dot colour per status, drawn from the app's chart palette.
const statusDot: Record<BoundaryDecision["status"], string> = {
  applicable: "hsl(var(--chart-1))",
  excluded: "hsl(var(--chart-2))",
  not_relevant: "hsl(var(--muted-foreground))",
  awaiting_assessment: "hsl(var(--chart-5))",
};

export default function InventoryBoundaryPanel({ project, entries, canWrite, defaultExpanded = false }: Props) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [openTarget, setOpenTarget] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [feedback, setFeedback] = useState<{ target: string; message: string; error?: boolean } | null>(null);

  const groupedTargets = useMemo(
    () => [1, 2, 3].map((scope) => ({
      scope,
      targets: boundaryTargets.filter((target) => target.scope === scope),
      categories: scopeCategories[scope as 1 | 2 | 3],
    })),
    [],
  );

  // One calm line per scope for the default view.
  const scopeSummary = useMemo(
    () => [1, 2, 3].map((scope) => {
      const overall = effectiveBoundary(project.inventoryBoundary, scope);
      const categories = scopeCategories[scope as 1 | 2 | 3];
      const adjusted = categories.filter((c) => project.inventoryBoundary?.[`category:${scope}:${c.key}`]).length;
      return { scope, status: overall?.status as BoundaryDecision["status"] | undefined, adjusted };
    }),
    [project.inventoryBoundary],
  );

  const saveMutation = useMutation({
    mutationFn: async ({ target, status, reason }: { target: string; status: BoundaryDecision["status"]; reason: string }) => {
      const response = await apiRequest("PATCH", `/api/projects/${project.id}/boundary`, { target, status, reason });
      return response.json() as Promise<Project>;
    },
    onSuccess: (updatedProject, variables) => {
      queryClient.setQueryData(["/api/projects", project.id], updatedProject);
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      setDrafts((current) => {
        const next = { ...current };
        delete next[variables.target];
        return next;
      });
      setFeedback({ target: variables.target, message: "Decision saved." });
    },
    onError: (error: Error, variables) => {
      setFeedback({ target: variables.target, message: error.message || "Could not save this decision. Try again.", error: true });
    },
  });

  const titleFor = (key: string) => boundaryTargets.find((target) => target.key === key)?.label ?? key;
  const currentDraft = (key: string): Draft => {
    if (drafts[key]) return drafts[key];
    const direct = project.inventoryBoundary?.[key];
    return { status: direct?.status ?? "", reason: direct?.reason ?? "" };
  };

  const save = (key: string) => {
    const draft = currentDraft(key);
    if (!draft.status || !draft.reason.trim()) {
      setFeedback({ target: key, message: "Choose a status and add a reason before saving.", error: true });
      return;
    }
    setFeedback(null);
    saveMutation.mutate({ target: key, status: draft.status, reason: draft.reason.trim() });
  };

  const renderTarget = (target: (typeof boundaryTargets)[number], categoryName?: string) => {
    const direct = project.inventoryBoundary?.[target.key];
    const effective = effectiveBoundary(project.inventoryBoundary, target.scope, target.category);
    const inherited = Boolean(target.category && effective && !direct);
    const matchingEntries = entries.filter((entry) => entry.scope === target.scope && (!target.category || entry.scopeCategory === target.category));
    const isOpen = openTarget === target.key;
    const draft = currentDraft(target.key);
    const isPending = saveMutation.isPending && saveMutation.variables?.target === target.key;
    const feedbackForTarget = feedback?.target === target.key;
    const effectiveStatus = effective?.status;

    return (
      <div key={target.key} className="border-t first:border-t-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{categoryName ?? `Scope ${target.scope} overall`}</span>
              {effectiveStatus ? (
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusTone[effectiveStatus]}`}>
                  {boundaryStatuses[effectiveStatus]}{inherited ? " · inherited" : ""}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground">
                  <CircleHelp className="h-3 w-3" /> Not recorded
                </span>
              )}
            </div>
            {effective && (
              <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                {effective.reason}
                {inherited && <span className="ml-1">· from Scope {target.scope}</span>}
              </p>
            )}
          </div>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-label={`${matchingEntries.length} emission entries`}>
            {matchingEntries.length} {matchingEntries.length === 1 ? "entry" : "entries"}
          </span>
          {canWrite && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 px-2"
              aria-expanded={isOpen}
              aria-controls={`boundary-editor-${target.key}`}
              onClick={() => {
                setOpenTarget(isOpen ? null : target.key);
                setFeedback(null);
              }}
            >
              {direct ? "Edit" : "Set decision"}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
            </Button>
          )}
        </div>
        {isOpen && canWrite && (
          <div id={`boundary-editor-${target.key}`} className="animate-in fade-in slide-in-from-top-1 duration-200 border-t bg-muted/20 px-3 py-3 sm:px-4">
            {inherited && (
              <p className="mb-3 text-xs text-muted-foreground">
                This category currently inherits the Scope {target.scope} decision. Saving here records a category-specific decision.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-[minmax(180px,0.7fr)_minmax(0,1.7fr)]">
              <div className="space-y-1.5">
                <Label htmlFor={`boundary-status-${target.key}`} className="text-xs">Boundary status</Label>
                <Select
                  value={draft.status}
                  onValueChange={(value) => setDrafts((current) => ({ ...current, [target.key]: { ...currentDraft(target.key), status: value as Draft["status"] } }))}
                >
                  <SelectTrigger id={`boundary-status-${target.key}`} aria-label={`Boundary status for ${titleFor(target.key)}`} className="h-9">
                    <SelectValue placeholder="Choose a status" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(boundaryStatuses).map(([value, label]) => (
                      <SelectItem key={value} value={value}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`boundary-reason-${target.key}`} className="text-xs">Reason <span className="text-destructive">(required)</span></Label>
                <Textarea
                  id={`boundary-reason-${target.key}`}
                  value={draft.reason}
                  onChange={(event) => setDrafts((current) => ({ ...current, [target.key]: { ...currentDraft(target.key), reason: event.target.value } }))}
                  placeholder="Record the basis and evidence for this boundary decision."
                  maxLength={2000}
                  rows={2}
                  className="min-h-[58px] resize-y text-sm"
                />
              </div>
            </div>
            {feedbackForTarget && (
              <p role={feedback.error ? "alert" : "status"} className={`mt-2 text-xs ${feedback.error ? "text-destructive" : "text-emerald-700 dark:text-emerald-400"}`}>
                {feedback.message}
              </p>
            )}
            <div className="mt-3 flex justify-end">
              <Button type="button" size="sm" className="h-8 gap-1.5" disabled={isPending} onClick={() => save(target.key)}>
                {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : feedbackForTarget && !feedback.error ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
                {isPending ? "Saving…" : "Save decision"}
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const conflicts = entries.filter((entry) => {
    const status = effectiveBoundary(project.inventoryBoundary, entry.scope, entry.scopeCategory)?.status;
    return status === "excluded" || status === "not_relevant";
  }).length;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="px-4 py-4 sm:px-5">
        <CardTitle className="font-serif text-lg font-medium">Inventory boundary</CardTitle>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          What you are counting, and anything you have chosen to leave out. This is a record for reviewers; it does not change your totals.
        </p>
      </CardHeader>
      <CardContent className="p-0">
        {/* Default view: one calm line per scope. */}
        <div className="divide-y">
          {scopeSummary.map((s) => (
            <div key={s.scope} className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: s.status ? statusDot[s.status] : "hsl(var(--muted-foreground) / 0.35)" }}
              />
              <span className="text-sm font-medium">Scope {s.scope}</span>
              <span className="text-sm text-muted-foreground">
                {s.status ? boundaryStatuses[s.status] : "Not set yet"}
              </span>
              {s.adjusted > 0 && (
                <span className="ml-auto text-xs text-muted-foreground">{s.adjusted} {s.adjusted === 1 ? "category" : "categories"} adjusted</span>
              )}
            </div>
          ))}
        </div>

        {conflicts > 0 && (
          <div role="note" className="flex gap-2 border-t border-amber-300/70 bg-amber-50/70 px-4 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200 sm:px-5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{conflicts} {conflicts === 1 ? "entry sits" : "entries sit"} in an area marked excluded or not relevant. They stay counted in your totals; this record does not remove them.</span>
          </div>
        )}

        <div className="border-t px-4 py-2.5 sm:px-5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 px-2 text-sm"
            aria-expanded={expanded}
            aria-controls="boundary-detail"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? "Hide details" : canWrite ? "Review boundary decisions" : "View boundary decisions"}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
          </Button>
        </div>

        {expanded && (
          <div id="boundary-detail" className="border-t">
            <div className="divide-y">
              {groupedTargets.map(({ scope, targets, categories }) => (
                <section key={scope} aria-labelledby={`boundary-scope-${scope}`}>
                  <div className="flex items-center justify-between bg-muted/10 px-3 py-2 sm:px-4">
                    <h3 id={`boundary-scope-${scope}`} className="text-xs font-semibold text-muted-foreground">Scope {scope}</h3>
                    <span className="text-[11px] text-muted-foreground">
                      {targets.slice(1).filter((target) => effectiveBoundary(project.inventoryBoundary, scope, target.category)).length}/{categories.length} categories decided
                    </span>
                  </div>
                  {renderTarget(targets[0])}
                  {targets.slice(1).map((target) => {
                    const category = categories.find((item) => item.key === target.category);
                    return renderTarget(target, category?.label ?? target.category);
                  })}
                </section>
              ))}
            </div>
            <div className="border-t bg-muted/15 px-4 py-3 text-xs leading-relaxed text-muted-foreground sm:px-5">
              {boundaryDisclaimer}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

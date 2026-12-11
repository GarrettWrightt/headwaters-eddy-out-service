import { useEffect, useState } from "react";
import { Loader2, Check, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { trackEvent } from "@/lib/analytics";
import { SCOPE_STEPS } from "@/lib/guided-questions";
import { questionForCountry, factorSearchQuery, factorSourceForQuestion } from "@/lib/activity-guidance";
import { activityDenominator } from "@shared/activity-units";
import type { EmissionFactor } from "@shared/schema";

interface BestMatch { factor: EmissionFactor | null; matchType?: string }

/**
 * A compact, single-scope "type a number and save" panel. It reuses the guided
 * questions for one scope so each row carries a real activity, unit and factor,
 * and posts emission entries without leaving the page. After saving it refreshes
 * the entry, verification, data-quality and reduction-plan caches so the
 * walkthrough totals and the Reductionate panel update in place.
 */
export function ScopeQuickAdd({ projectId, scope, projectCountry, onSaved }: {
  projectId: string;
  scope: number;
  projectCountry?: string;
  onSaved?: (count: number) => void;
}) {
  const { toast } = useToast();
  const step = SCOPE_STEPS.find((s) => s.scope === scope);
  const questions = (step?.questions ?? []).map((q) => questionForCountry(q, projectCountry));

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [matched, setMatched] = useState<Record<string, BestMatch>>({});
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(0);

  // Reset drafts when the scope changes, then look up a best-match factor per row.
  useEffect(() => {
    setAnswers({});
    setJustSaved(0);
    setMatched({});
    if (!projectCountry || !step) return;
    let cancelled = false;
    (async () => {
      const results: Record<string, BestMatch> = {};
      for (const q of step.questions) {
        try {
          const res = await fetch(`/api/emission-factors/best-match?${factorSearchQuery(q, projectCountry, projectId)}`);
          if (res.ok) results[q.key] = await res.json();
        } catch { /* ignore per-row lookup failures */ }
      }
      if (!cancelled) setMatched(results);
    })();
    return () => { cancelled = true; };
  }, [projectId, scope, projectCountry]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!step) return null;

  const filled = questions.filter((q) => Number(answers[q.key]) > 0);

  const save = async () => {
    if (!filled.length) return;
    setSaving(true);
    let created = 0;
    try {
      for (const q of filled) {
        const payload: Record<string, unknown> = {
          projectId, scope, scopeCategory: q.scopeCategory, description: q.description,
          activityData: Number(answers[q.key]), activityUnit: q.unit, dataQuality: "estimated",
          notes: "Added in the walkthrough",
        };
        const m = matched[q.key];
        if (m?.factor) payload.emissionFactorId = m.factor.id;
        else {
          payload.customEmissionFactor = q.defaultFactor;
          const original = SCOPE_STEPS.flatMap((s) => s.questions).find((o) => o.key === q.key)!;
          payload.customFactorSource = factorSourceForQuestion(q, original);
        }
        await apiRequest("POST", "/api/emission-entries", payload);
        created++;
      }
      for (const key of [["/api/emission-entries"], ["/api/projects", projectId, "entries"], ["/api/projects", projectId, "verification"], ["/api/projects", projectId, "data-quality"], [`/api/projects/${projectId}/reduction-plan`]]) {
        queryClient.invalidateQueries({ queryKey: key });
      }
      trackEvent("emission_entry_created", { project_id: projectId, source: "walkthrough" });
      setAnswers({});
      setJustSaved(created);
      onSaved?.(created);
      toast({ title: `Added ${created} ${created === 1 ? "entry" : "entries"}`, description: "Totals and reduction ideas updated." });
    } catch (err: any) {
      toast({ title: "Couldn't save", description: err?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3" data-testid={`scope-quick-add-${scope}`}>
      <div className="space-y-3">
        {questions.map((q) => {
          const m = matched[q.key];
          return (
            <div key={q.key} className="space-y-1">
              <Label htmlFor={`qa-${q.key}`} className="text-sm">{q.prompt}</Label>
              <div className="flex items-center gap-2">
                <Input
                  id={`qa-${q.key}`}
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  placeholder="0"
                  className="min-w-0"
                  value={answers[q.key] ?? ""}
                  onChange={(e) => setAnswers((p) => ({ ...p, [q.key]: e.target.value }))}
                  data-testid={`input-qa-${q.key}`}
                />
                <span className="w-32 shrink-0 text-xs text-muted-foreground">{q.unitLabel}</span>
              </div>
              {m?.factor ? (
                <p className="text-xs text-muted-foreground">Factor: {m.factor.co2eFactor} kgCO2e/{activityDenominator(m.factor.unit)} ({m.factor.source} {m.factor.sourceYear})</p>
              ) : (
                <p className="text-xs text-muted-foreground">Guided estimate: {q.defaultFactor} kgCO2e/{q.unit}. Refine later if needed.</p>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" className="gap-1" onClick={save} disabled={saving || filled.length === 0} data-testid={`button-quick-add-${scope}`}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {saving ? "Saving…" : `Save ${filled.length || ""} to Scope ${scope}`.trim()}
        </Button>
        {justSaved > 0 && !saving && (
          <span className="flex items-center gap-1 text-xs text-primary" data-testid={`quick-add-saved-${scope}`}>
            <Check className="h-3.5 w-3.5" /> Added {justSaved}. Add more or continue.
          </span>
        )}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Loader2, Check, Plus, ArrowRight, ArrowLeft, HelpCircle, Pencil, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { trackEvent } from "@/lib/analytics";
import { SCOPE_STEPS } from "@/lib/guided-questions";
import { questionForCountry, factorSearchQuery, factorSourceForQuestion, prefillQuestionQuantity } from "@/lib/activity-guidance";
import { guidedCategoryInScope } from "@/lib/guided-rightsize";
import { activityDenominator } from "@shared/activity-units";
import type { InventoryBoundary } from "@shared/inventory-boundary";
import type { EmissionFactor } from "@shared/schema";

interface BestMatch { factor: EmissionFactor | null; matchType?: string }

/**
 * A guided, one-question-at-a-time entry for a single scope. Instead of a wall
 * of inputs, it walks the person through the scope's questions like a
 * conversation: ask one thing, take a number or a skip, move on, then show a
 * short review before saving. The questions carry a real activity, unit and
 * factor, so each saved line computes emissions. US-first: a project with no
 * country set is treated as the United States, so natural gas asks for therms
 * and fuel asks for gallons by default. After saving it refreshes the entry,
 * verification, data-quality and reduction-plan caches so the walkthrough
 * totals and the reduction ideas update in place.
 */
export function ScopeQuickAdd({ projectId, scope, projectCountry, boundary, onSaved }: {
  projectId: string;
  scope: number;
  projectCountry?: string;
  boundary?: InventoryBoundary;
  onSaved?: (count: number) => void;
}) {
  const { toast } = useToast();
  const country = projectCountry && projectCountry.trim() ? projectCountry : "US";
  const step = SCOPE_STEPS.find((s) => s.scope === scope);
  // Right-size: only ask about sources the boundary hasn't ruled out, so people
  // see the fields that apply to them (the collection plan drives this).
  const baseQuestions = (step?.questions ?? []).filter((q) => guidedCategoryInScope(boundary, scope, q.scopeCategory));
  const questions = baseQuestions.map((q) => questionForCountry(q, country));

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [matched, setMatched] = useState<Record<string, BestMatch>>({});
  const [idx, setIdx] = useState(0); // 0..questions.length-1 = a question; questions.length = review
  const [showHelp, setShowHelp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(0);
  const [prefillNote, setPrefillNote] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Set synchronously at the top of save() so a fast double/triple-click can't
  // post the same entries twice: the `saving` state only disables the button
  // after a re-render, which a same-tick second click beats.
  const savingRef = useRef(false);

  const prefillKey = `headwaters.pdf_prefill.${projectId}`;

  // Reset drafts and the conversation when the scope changes, then look up a
  // best-match factor per question so each one shows a real emission factor.
  useEffect(() => {
    // Seed from a scanned bill if the import page left values for this project.
    // Read only (never clear here): a double-mount must not wipe the seed, so
    // the values are instead consumed on save and can't be entered twice.
    let seed: Record<string, string> = {};
    try {
      const raw = sessionStorage.getItem(prefillKey);
      if (raw) {
        const rows = JSON.parse(raw) as Array<{ scopeCategory: string; activityData: number; activityUnit?: string; description?: string }>;
        if (Array.isArray(rows)) for (const qq of questions) {
          const v = prefillQuestionQuantity(qq, rows);
          if (v !== null) seed[qq.key] = v;
        }
      }
    } catch { /* ignore malformed prefill */ }
    setAnswers(seed);
    setPrefillNote(Object.keys(seed).length > 0);
    setJustSaved(0);
    setMatched({});
    setIdx(0);
    setShowHelp(false);
    if (!step) return;
    let cancelled = false;
    (async () => {
      const results: Record<string, BestMatch> = {};
      for (const q of baseQuestions) {
        try {
          const res = await fetch(`/api/emission-factors/best-match?${factorSearchQuery(q, country, projectId)}`);
          if (res.ok) results[q.key] = await res.json();
        } catch { /* ignore per-question lookup failures */ }
      }
      if (!cancelled) setMatched(results);
    })();
    return () => { cancelled = true; };
  }, [projectId, scope, country]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep focus on the current question's input so the person can just type.
  useEffect(() => { inputRef.current?.focus(); setShowHelp(false); }, [idx]);

  if (!step) return null;
  // The boundary ruled out every source in this scope — nothing to ask here.
  if (!questions.length) {
    return (
      <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground" data-testid={`qa-none-${scope}`}>
        You marked Scope {scope} not relevant in the boundary, so there's nothing to enter here. Change the boundary if that's not right.
      </div>
    );
  }

  const onReview = idx >= questions.length;
  const q = questions[Math.min(idx, questions.length - 1)];
  const filled = questions.filter((qq) => Number(answers[qq.key]) > 0);
  const hasValue = !onReview && Number(answers[q.key]) > 0;
  const isLast = idx === questions.length - 1;

  const factorNote = (key: string, fallbackFactor: number, fallbackUnit: string) => {
    const m = matched[key];
    return m?.factor
      ? `Factor: ${m.factor.co2eFactor} kgCO2e/${activityDenominator(m.factor.unit)} (${m.factor.source} ${m.factor.sourceYear})`
      : `Guided estimate: ${fallbackFactor} kgCO2e/${fallbackUnit}. You can refine it later.`;
  };

  const next = () => setIdx((i) => Math.min(i + 1, questions.length));
  const back = () => setIdx((i) => Math.max(i - 1, 0));
  const editAnswer = (key: string) => {
    const at = questions.findIndex((qq) => qq.key === key);
    if (at >= 0) setIdx(at);
  };

  const save = async () => {
    if (!filled.length) return;
    if (savingRef.current) return; // a save is already in flight — ignore repeat clicks
    savingRef.current = true;
    setSaving(true);
    let created = 0;
    try {
      for (const qq of filled) {
        const payload: Record<string, unknown> = {
          projectId, scope, scopeCategory: qq.scopeCategory, description: qq.description,
          activityData: Number(answers[qq.key]), activityUnit: qq.unit, dataQuality: "estimated",
          notes: "Added in the walkthrough",
        };
        const m = matched[qq.key];
        if (m?.factor) payload.emissionFactorId = m.factor.id;
        else {
          payload.customEmissionFactor = qq.defaultFactor;
          const original = SCOPE_STEPS.flatMap((s) => s.questions).find((o) => o.key === qq.key)!;
          payload.customFactorSource = factorSourceForQuestion(qq, original);
        }
        await apiRequest("POST", "/api/emission-entries", payload);
        created++;
      }
      for (const key of [["/api/emission-entries"], ["/api/projects", projectId, "entries"], ["/api/projects", projectId, "verification"], ["/api/projects", projectId, "data-quality"], [`/api/projects/${projectId}/reduction-plan`]]) {
        queryClient.invalidateQueries({ queryKey: key });
      }
      // Consume any scanned-bill prefill for this scope's categories so it is
      // never re-seeded (and so "add more" starts blank, not with the bill).
      try {
        const raw = sessionStorage.getItem(prefillKey);
        if (raw) {
          const rows = JSON.parse(raw) as Array<{ scopeCategory: string }>;
          const scopeCats = new Set(questions.map((qq) => qq.scopeCategory));
          const remaining = Array.isArray(rows) ? rows.filter((r) => !scopeCats.has(r.scopeCategory)) : [];
          if (remaining.length) sessionStorage.setItem(prefillKey, JSON.stringify(remaining));
          else sessionStorage.removeItem(prefillKey);
        }
      } catch { /* ignore */ }
      trackEvent("emission_entry_created", { project_id: projectId, source: "walkthrough" });
      setAnswers({});
      setPrefillNote(false);
      setJustSaved(created); // stay on the review step and show a confirmation
      onSaved?.(created);
      toast({ title: `Added ${created} ${created === 1 ? "entry" : "entries"}`, description: "Totals and reduction ideas updated." });
    } catch (err: any) {
      toast({ title: "Couldn't save", description: err?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  const addMore = () => { setAnswers({}); setJustSaved(0); setIdx(0); setPrefillNote(false); };

  // Shown when values were seeded from a scanned bill, so people check them.
  const prefillBanner = prefillNote ? (
    <div className="flex items-start gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs" data-testid={`qa-prefill-note-${scope}`}>
      <ScanLine className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
      <span><span className="font-medium text-foreground">Filled in from your scanned bill.</span> <span className="text-muted-foreground">Check each number before you save.</span></span>
    </div>
  ) : null;

  // After saving, stay on the review step and confirm what went in, with a way
  // to add more to this scope. The walkthrough carries you to the next scope.
  if (onReview && justSaved > 0) {
    return (
      <div className="space-y-4" data-testid={`scope-quick-add-${scope}`}>
        <div className="flex items-start gap-2 rounded-lg border border-primary/40 bg-primary/10 p-4">
          <Check className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div>
            <p className="text-sm font-medium" data-testid={`quick-add-saved-${scope}`}>
              Added {justSaved} {justSaved === 1 ? "entry" : "entries"} to Scope {scope}.
            </p>
            <p className="text-xs text-muted-foreground">Your totals and reduction ideas updated.</p>
          </div>
        </div>
        <Button size="sm" variant="outline" className="gap-1" onClick={addMore} data-testid={`button-qa-addmore-${scope}`}>
          <Plus className="h-4 w-4" /> Add more to Scope {scope}
        </Button>
      </div>
    );
  }

  // The review step: a short recap of what they entered, then one Save.
  if (onReview) {
    return (
      <div className="space-y-4" data-testid={`scope-quick-add-${scope}`}>
        {prefillBanner}
        <div className="rounded-lg border bg-muted/30 p-4 space-y-3" data-testid="qa-review">
          <p className="text-sm font-medium">Here's what you've got for Scope {scope}</p>
          {filled.length === 0 ? (
            <p className="text-sm text-muted-foreground">You skipped every question. Go back to type a number, or continue — you can always come back.</p>
          ) : (
            <ul className="space-y-1.5">
              {questions.map((qq) => {
                const val = Number(answers[qq.key]);
                const kept = val > 0;
                return (
                  <li key={qq.key} className="flex items-center justify-between gap-3 text-sm" data-testid={`qa-review-${qq.key}`}>
                    <span className={kept ? "" : "text-muted-foreground line-through"}>
                      {qq.description}
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className={kept ? "font-medium tabular-nums" : "text-muted-foreground text-xs"}>
                        {kept ? `${val.toLocaleString()} ${qq.unitLabel}` : "skipped"}
                      </span>
                      <button type="button" onClick={() => editAnswer(qq.key)} className="text-muted-foreground hover:text-foreground" aria-label={`Edit ${qq.description}`} data-testid={`button-qa-edit-${qq.key}`}>
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="outline" className="gap-1" onClick={back} disabled={saving} data-testid="button-qa-back">
            <ArrowLeft className="h-4 w-4" /> Back
          </Button>
          <Button size="sm" className="gap-1" onClick={save} disabled={saving || filled.length === 0} data-testid={`button-quick-add-${scope}`}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {saving ? "Saving…" : `Save ${filled.length || ""} to Scope ${scope}`.trim()}
          </Button>
        </div>
      </div>
    );
  }

  // A single question, asked on its own.
  return (
    <div className="space-y-4" data-testid={`scope-quick-add-${scope}`}>
      {prefillBanner}
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground" data-testid="qa-progress">
          Question {idx + 1} of {questions.length}
        </span>
        <div className="flex gap-1">
          {questions.map((qq, i) => (
            <span key={qq.key} className={`h-1.5 w-5 rounded-full ${i === idx ? "bg-primary" : Number(answers[qq.key]) > 0 ? "bg-primary/40" : "bg-muted"}`} />
          ))}
        </div>
      </div>

      <div className="space-y-3" data-testid={`qa-question-${scope}`}>
        <p className="text-base font-medium leading-snug" data-testid="qa-prompt">{q.prompt}</p>
        <p className="text-sm text-muted-foreground">{q.helper}</p>

        <div className="flex items-center gap-2">
          <Input
            ref={inputRef}
            id={`qa-${q.key}`}
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            placeholder="0"
            className="max-w-[12rem]"
            value={answers[q.key] ?? ""}
            onChange={(e) => setAnswers((p) => ({ ...p, [q.key]: e.target.value }))}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); next(); } }}
            data-testid={`input-qa-${q.key}`}
          />
          <span className="text-sm text-muted-foreground">{q.unitLabel}</span>
        </div>

        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>{factorNote(q.key, q.defaultFactor, q.unit)}</span>
        </div>

        <button type="button" onClick={() => setShowHelp((s) => !s)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" data-testid="button-qa-help">
          <HelpCircle className="h-3.5 w-3.5" /> Where do I find this?
        </button>
        {showHelp && (
          <p className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground" data-testid="qa-where">{q.whereToFind}</p>
        )}
      </div>

      <div className="flex items-center gap-3">
        {idx > 0 && (
          <Button size="sm" variant="ghost" className="gap-1" onClick={back} data-testid="button-qa-back">
            <ArrowLeft className="h-4 w-4" /> Back
          </Button>
        )}
        <Button size="sm" className="gap-1" onClick={next} data-testid="button-qa-next">
          {hasValue ? (isLast ? "Review" : "Next") : (isLast ? "Skip & review" : "Skip")}
          <ArrowRight className="h-4 w-4" />
        </Button>
        {filled.length > 0 && (
          <span className="text-xs text-muted-foreground">{filled.length} answered so far</span>
        )}
      </div>
    </div>
  );
}

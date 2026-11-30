import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { openAssistant } from "@/components/assistant-widget";
import { trackEvent } from "@/lib/analytics";
import { SCOPE_STEPS, FACTOR_SOURCE } from "@/lib/guided-questions";
import { VerificationGate } from "@/components/verification-gate";
import {
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Loader2,
  HelpCircle,
  PartyPopper,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Info,
  ScanLine,
  MapPin,
} from "lucide-react";
import { useLocation } from "wouter";
import type { EmissionFactor } from "@shared/schema";
import { questionForCountry, factorSearchQuery, factorSourceForQuestion, prefillQuestionQuantity } from "@/lib/activity-guidance";
import { countryUnitText, activityDenominator, convertActivity } from "@shared/activity-units";
import { ActivityInputGuidance, ActivityConversion } from "@/components/activity-input-guidance";

interface BestMatchResult {
  factor: EmissionFactor | null;
  matchType: "country" | "regional" | "global";
}

interface QuickQuestionsProps {
  projectId: string;
  projectCountry?: string;
  onDone: () => void;
}

export function QuickQuestions({ projectId, projectCountry, onDone }: QuickQuestionsProps) {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  // stepIndex 0..2 → SCOPE_STEPS index; at totalSteps = done
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [createdCount, setCreatedCount] = useState(0);

  // "What you'll need" collapsible
  const [needsOpen, setNeedsOpen] = useState(true);
  // "Where to find this" expanded per question key
  const [hintOpen, setHintOpen] = useState<Record<string, boolean>>({});

  // Matched factors: keyed by question scopeCategory
  const [matchedFactors, setMatchedFactors] = useState<Record<string, BestMatchResult>>({});
  const [loadingFactors, setLoadingFactors] = useState(false);
  const [answerCountry, setAnswerCountry] = useState(projectCountry);

  // Verification gate — shown before saving the final scope
  const [showGate, setShowGate] = useState(false);
  const [gateEntryCount, setGateEntryCount] = useState(0);

  const [prefillBanner, setPrefillBanner] = useState(false);

  // On mount: check for PDF-extracted prefill data stored by the import page
  useEffect(() => {
    const raw = sessionStorage.getItem(`headwaters.pdf_prefill.${projectId}`);
    if (!raw) return;
    try {
      const prefilled: Array<{ scopeCategory: string; activityData: number; activityUnit?: string; description?: string }> = JSON.parse(raw);
      sessionStorage.removeItem(`headwaters.pdf_prefill.${projectId}`);
      const newAnswers: Record<string, string> = {};
      for (const step of SCOPE_STEPS) {
        for (const q of step.questions) {
          const value = prefillQuestionQuantity(questionForCountry(q, projectCountry), prefilled);
          if (value !== null) newAnswers[q.key] = value;
        }
      }
      if (Object.keys(newAnswers).length > 0) {
        setAnswers(newAnswers);
        setPrefillBanner(true);
      }
    } catch {
      // ignore malformed data
    }
  }, [projectId]);

  const scopeSteps = SCOPE_STEPS.map(s => ({ ...s, questions: s.questions.map(q => questionForCountry(q, projectCountry)) }));
  const currentScope = scopeSteps[stepIndex];
  const totalSteps = SCOPE_STEPS.length;
  const isLastScope = stepIndex === totalSteps - 1;
  const progressPct = Math.round((stepIndex / totalSteps) * 100);

  const setAnswer = (key: string, value: string) =>
    setAnswers((prev) => ({ ...prev, [key]: value }));

  const toggleHint = (key: string) =>
    setHintOpen((prev) => ({ ...prev, [key]: !prev[key] }));

  // Fetch best-match factors for the current scope step
  const fetchMatchedFactors = async (scopeIndex: number) => {
    setMatchedFactors({});
    if (!projectCountry) return;
    const scopeStep = SCOPE_STEPS[scopeIndex];
    if (!scopeStep) return;
    const results: Record<string, BestMatchResult> = {};
    setLoadingFactors(true);
    try {
      for (const q of scopeStep.questions) {
        try {
          const res = await fetch(
            `/api/emission-factors/best-match?${factorSearchQuery(q, projectCountry, projectId || undefined)}`
          );
          if (res.ok) {
            const data = await res.json();
            results[q.key] = data;
          }
        } catch {
          // ignore per-question failures
        }
      }
      setMatchedFactors(results);
    } catch {
      // ignore
    } finally {
      setLoadingFactors(false);
    }
  };

  // Fetch on mount for first scope if country is known
  useEffect(() => {
    if (answerCountry !== projectCountry) {
      setAnswers(previous => Object.fromEntries(Object.entries(previous).map(([key, value]) => {
        const original = SCOPE_STEPS.flatMap(s => s.questions).find(q => q.key === key);
        if (!original || !value || !Number.isFinite(Number(value))) return [key, value];
        return [key, String(convertActivity(Number(value), questionForCountry(original, answerCountry).unit, questionForCountry(original, projectCountry).unit))];
      })));
      setAnswerCountry(projectCountry);
      toast({ title: "Draft quantities converted", description: "Saved entries have not changed." });
    }
    void fetchMatchedFactors(stepIndex);
  }, [projectCountry, projectId, stepIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveScopeAndContinue = async () => {
    if (!currentScope) return;
    const toCreate = currentScope.questions.filter((q) => {
      const v = answers[q.key];
      return v !== undefined && v !== "" && Number(v) > 0;
    });

    setSaving(true);
    let created = 0;
    try {
      for (const q of toCreate) {
        const matched = matchedFactors[q.key];
        const payload: Record<string, unknown> = {
          projectId,
          scope: currentScope.scope,
          scopeCategory: q.scopeCategory,
          description: q.description,
          activityData: Number(answers[q.key]),
          activityUnit: q.unit,
          dataQuality: "estimated",
          notes: "Added via quick questions",
        };

        if (matched?.factor) {
          payload.emissionFactorId = matched.factor.id;
        } else {
          payload.customEmissionFactor = q.defaultFactor;
          payload.customFactorSource = factorSourceForQuestion(q, SCOPE_STEPS.flatMap(s => s.questions).find(original => original.key === q.key)!);
        }

        await apiRequest("POST", "/api/emission-entries", payload);
        created++;
      }
      const newTotal = createdCount + created;
      setCreatedCount(newTotal);
      if (created > 0) {
        queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
        queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId, "entries"] });
        trackEvent("emission_entry_created", { project_id: projectId, source: "quick_questions" });
      }
      setShowGate(false);
      const nextIdx = stepIndex + 1;
      setStepIndex(nextIdx);
      setNeedsOpen(true);
    } catch (err: any) {
      toast({ title: "Couldn't save", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // For the final scope: count non-zero answers and show the gate before saving
  const handleLastScopeFinish = () => {
    if (!currentScope) return;
    const count = currentScope.questions.filter((q) => {
      const v = answers[q.key];
      return v !== undefined && v !== "" && Number(v) > 0;
    }).length;
    if (count === 0) {
      setStepIndex(stepIndex + 1);
      return;
    }
    setGateEntryCount(count);
    setShowGate(true);
  };

  // Done screen
  if (stepIndex >= totalSteps) {
    return (
      <div className="flex flex-col items-center text-center py-8 gap-4" data-testid="quick-questions-done">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
          <PartyPopper className="h-7 w-7" />
        </div>
        <div>
          <h2 className="text-lg font-bold">All done!</h2>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm">
            You added <span className="font-semibold text-foreground">{createdCount}</span>{" "}
            emission {createdCount === 1 ? "entry" : "entries"}. They're quick estimates — review
            and refine them anytime from the table below.
          </p>
        </div>
        <Button onClick={onDone} data-testid="button-quick-questions-finish">
          Done <CheckCircle2 className="h-4 w-4 ml-1" />
        </Button>
      </div>
    );
  }

  // Verification gate — shown after the last scope's questions
  if (showGate) {
    return (
      <VerificationGate
        entryCount={gateEntryCount}
        isPending={saving}
        onBack={() => setShowGate(false)}
        onVerified={saveScopeAndContinue}
        data-testid="quick-questions-gate"
      />
    );
  }

  const ScopeIcon = currentScope.icon;

  return (
    <div className="min-w-0 space-y-4" data-testid={`quick-questions-scope-${currentScope.scope}`}>
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Step {stepIndex + 1} of {totalSteps}</span>
          <span>{createdCount} added</span>
        </div>
        <Progress value={progressPct} className="h-2" />
      </div>

      {/* Prefill banner — shown when returning from PDF bill scan */}
      {prefillBanner && (
        <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-xs" data-testid="qq-prefill-banner">
          <ScanLine className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
          <div className="flex-1">
            <span className="font-medium text-foreground">Values pre-filled from your scanned bill.</span>
            <span className="text-muted-foreground ml-1">Review and adjust before saving — these are the figures extracted from your document.</span>
          </div>
          <button
            type="button"
            onClick={() => setPrefillBanner(false)}
            className="text-muted-foreground hover:text-foreground ml-1 shrink-0"
            aria-label="Dismiss"
          >×</button>
        </div>
      )}

      {/* "What you'll need" collapsible */}
      <Collapsible open={needsOpen} onOpenChange={setNeedsOpen}>
        <CollapsibleTrigger asChild>
          <button className="w-full flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-sm hover:bg-muted/60 transition-colors" data-testid={`button-qq-needs-toggle-${currentScope.scope}`}>
            <span className="flex items-center gap-2 font-medium text-xs">
              <BookOpen className="h-3.5 w-3.5 text-primary" />
              What to have ready
            </span>
            {needsOpen ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="rounded-b-lg border border-t-0 bg-muted/20 px-3 py-2 space-y-1.5">
            {currentScope.documentsNeeded.map((doc, i) => (
              <div key={i} className="flex gap-2 text-xs">
                <CheckCircle2 className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                <div>
                  <span className="font-medium">{doc.label}</span>
                  <span className="text-muted-foreground"> — {countryUnitText(doc.example, projectCountry)}</span>
                </div>
              </div>
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>

      <div className="flex items-center gap-2">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-primary">
          <ScopeIcon className="h-5 w-5" />
        </div>
        <div>
          <p className="font-semibold">{currentScope.title}</p>
          <Badge variant="secondary" className="text-[10px] mt-0.5">Scope {currentScope.scope}</Badge>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{currentScope.intro}</p>

      <div className="space-y-5">
        {currentScope.questions.map((q) => {
          const matched = matchedFactors[q.key];
          const hintExpanded = hintOpen[q.key];
          return (
            <div key={q.key} className="space-y-1.5 border-b pb-4 last:border-b-0 last:pb-0">
              <Label htmlFor={`qq-${q.key}`} className="text-sm font-medium">{q.prompt}</Label>
              <p className="text-xs text-muted-foreground">{q.helper}</p>

              {/* "Where to find this" inline hint */}
              <button
                type="button"
                onClick={() => toggleHint(q.key)}
                className="flex items-center gap-1 text-xs text-primary hover:underline"
                data-testid={`button-qq-hint-${q.key}`}
              >
                <Info className="h-3 w-3" />
                {hintExpanded ? "Hide hint" : "Where to find this"}
              </button>
              {hintExpanded && (
                <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground" data-testid={`qq-hint-${q.key}`}>
                  <ActivityInputGuidance question={q} scope={currentScope.scope} factor={matched?.factor} />
                </div>
              )}

              <div className="flex items-center gap-2">
                <Input
                  id={`qq-${q.key}`}
                  className="min-w-0"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={answers[q.key] || ""}
                  onChange={(e) => setAnswer(q.key, e.target.value)}
                  data-testid={`input-qq-${q.key}`}
                />
                <span className="text-sm text-muted-foreground w-36 shrink-0 whitespace-normal">
                  {q.unitLabel}
                </span>
              </div>
              <ActivityConversion quantity={Number(answers[q.key] || 1)} unit={q.unit} factorUnit={matched?.factor?.unit || q.unit} />
              {!matched?.factor && <p className="text-xs text-muted-foreground">Guided estimate: {q.defaultFactor.toPrecision(6)} kgCO2e/{q.unit}. No compatible activity-specific published factor has been confirmed; review before reporting.</p>}

              {/* Scan a bill shortcut */}
              {q.isBillScannable && (
                <button
                  type="button"
                  onClick={() => {
                    onDone();
                    navigate(`/import?project=${projectId}&mode=pdf&returnTo=${encodeURIComponent(`/projects/${projectId}`)}`);
                  }}
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
                  data-testid={`button-qq-scan-${q.key}`}
                >
                  <ScanLine className="h-3.5 w-3.5" />
                  Scan a bill instead
                </button>
              )}

              {/* Location-matched factor callout */}
              {matched?.factor && (
                <div className="flex items-start gap-1.5 rounded-md bg-primary/5 border border-primary/20 px-2 py-1.5 text-xs" data-testid={`qq-factor-match-${q.key}`}>
                  <MapPin className="h-3 w-3 text-primary mt-0.5 shrink-0" />
                  <span className="text-muted-foreground">
                    {matched.factor.activityType}: {matched.factor.co2eFactor} kgCO2e/{activityDenominator(matched.factor.unit)} ({matched.factor.source} {matched.factor.sourceYear})
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <Button
          variant="ghost"
          onClick={() => { setStepIndex((s) => Math.max(0, s - 1)); setNeedsOpen(true); }}
          disabled={stepIndex === 0}
          data-testid="button-qq-back"
        >
          <ArrowLeft className="h-4 w-4 mr-1" /> Back
        </Button>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => openAssistant(`Help me with Scope ${currentScope.scope} data`)}
            data-testid="button-qq-help"
          >
            <HelpCircle className="h-4 w-4 mr-1" /> Need help?
          </Button>
          <Button
            onClick={isLastScope ? handleLastScopeFinish : saveScopeAndContinue}
            disabled={saving || loadingFactors}
            data-testid="button-qq-continue"
          >
            {saving ? (
              <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving…</>
            ) : isLastScope ? (
              <>Review & finish <ArrowRight className="h-4 w-4 ml-1" /></>
            ) : (
              <>Save & next <ArrowRight className="h-4 w-4 ml-1" /></>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

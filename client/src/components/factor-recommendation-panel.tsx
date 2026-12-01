import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronUp, Info, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface Slim {
  factor: { id: string; activityType: string; category: string | null; subcategory: string | null; unit: string; co2eFactor: number; region: string | null; source: string | null; sourceYear: string | null; gwpSource: string | null; sourceLocation: string | null; sourceFile: string | null };
  reasons: string[];
  match: string;
}
interface Rec { method: "spend" | "location" | "activity"; methodLabel: string; confidence: "high" | "medium" | "low"; recommended: Slim | null; alternatives: Slim[]; guidance: string[]; location: string }

const CONFIDENCE = {
  high: { label: "Strong match", className: "bg-primary/15 text-primary border-primary/30" },
  medium: { label: "Good match, check it", className: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800" },
  low: { label: "Your call", className: "bg-muted text-muted-foreground" },
} as const;

function useDebounced<T>(value: T, ms = 400) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/**
 * Recommends the best library factor for what the user has typed: spend-based
 * for currency, location-based grid factors for electricity, activity-based
 * otherwise, with the reasons and the next-better data to collect.
 */
export function FactorRecommendationPanel({ projectId, scope, scopeCategory, description, unit, selectedFactorId, onUse }: {
  projectId: string; scope: number; scopeCategory: string; description: string; unit: string; selectedFactorId?: string;
  onUse: (factor: Slim["factor"]) => void;
}) {
  const d = useDebounced(description), u = useDebounced(unit);
  const [showAlt, setShowAlt] = useState(false);
  const params = new URLSearchParams({ projectId, scope: String(scope), scopeCategory, description: d, unit: u });
  const url = `/api/emission-factors/recommend?${params}`;
  const { data } = useQuery<Rec>({ queryKey: [url], enabled: !!scopeCategory, staleTime: 60_000 });
  if (!scopeCategory || !data) return null;
  const top = data.recommended;
  const row = (s: Slim, primary: boolean) => {
    const chosen = selectedFactorId === s.factor.id;
    return (
      <div key={s.factor.id} className={`rounded-md border p-2.5 ${primary ? "bg-background" : ""}`}>
        <div className="flex flex-wrap items-start gap-2">
          <div className="flex-1 min-w-[200px]">
            <p className="text-sm font-medium">{s.factor.activityType}</p>
            <p className="text-xs text-muted-foreground">{s.factor.co2eFactor} {s.factor.unit} · {s.factor.region} · {s.factor.source} {s.factor.sourceYear}</p>
          </div>
          <Button type="button" size="sm" variant={chosen ? "secondary" : primary ? "default" : "outline"} className="h-7 gap-1" disabled={chosen} onClick={() => onUse(s.factor)} data-testid={primary ? "button-use-recommended" : undefined}>
            {chosen ? <><Check className="h-3 w-3" /> Selected</> : "Use this factor"}
          </Button>
        </div>
        <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
          {s.reasons.map((r) => <li key={r}>• {r}</li>)}
          {s.factor.sourceLocation && <li>• Source: {s.factor.sourceFile}, {s.factor.sourceLocation}</li>}
        </ul>
      </div>
    );
  };
  return (
    <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2" data-testid="panel-factor-recommendation">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="h-4 w-4 text-primary" />
        <span className="text-sm font-medium">Recommended factor</span>
        <Badge variant="outline">{data.methodLabel}</Badge>
        {top && <Badge variant="outline" className={CONFIDENCE[data.confidence].className}>{CONFIDENCE[data.confidence].label}</Badge>}
        {!d && <span className="text-xs text-muted-foreground">Add a description (e.g. "diesel vans") for a sharper match.</span>}
      </div>
      {top ? row(top, true) : null}
      {data.alternatives.length > 0 && (
        <button type="button" className="text-xs text-primary inline-flex items-center gap-1" onClick={() => setShowAlt((x) => !x)}>
          {showAlt ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />} {data.alternatives.length} alternatives
        </button>
      )}
      {showAlt && <div className="space-y-1.5">{data.alternatives.map((a) => row(a, false))}</div>}
      {data.guidance.length > 0 && (
        <ul className="space-y-1 text-xs">
          {data.guidance.map((g) => <li key={g} className="flex gap-1.5"><Info className="h-3.5 w-3.5 mt-px shrink-0 text-muted-foreground" />{g}</li>)}
        </ul>
      )}
    </div>
  );
}

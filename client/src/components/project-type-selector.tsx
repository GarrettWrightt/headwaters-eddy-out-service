import { useState, useMemo } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckCircle2, ChevronDown, X } from "lucide-react";
import { PROJECT_TYPES, rankTypes, getProjectTypeById, type ProjectType } from "@/lib/project-types";

interface ProjectTypeSelectorProps {
  value: string;
  onChange: (id: string) => void;
}

export function ProjectTypeSelector({ value, onChange }: ProjectTypeSelectorProps) {
  const [query, setQuery] = useState("");
  const [browseOpen, setBrowseOpen] = useState(false);

  const ranked = useMemo(() => rankTypes(query), [query]);
  const best = ranked[0];
  const others = ranked.slice(1, 3);
  const selected = value ? getProjectTypeById(value) : null;

  function pick(type: ProjectType) {
    onChange(type.id);
    setQuery("");
    setBrowseOpen(false);
  }

  function clear() {
    onChange("");
    setQuery("");
  }

  if (selected) {
    return (
      <div className="space-y-1.5">
        <Label>Project Type</Label>
        <div
          className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5"
          data-testid="project-type-selected"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
              <span className="text-sm font-medium truncate">{selected.name}</span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 pl-6">{selected.blurb}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={clear}
            data-testid="button-clear-project-type"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor="pt-query">Project Type</Label>
      <Input
        id="pt-query"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="e.g. 'track supplier emissions' or 'CDP disclosure'"
        autoComplete="off"
        data-testid="input-project-type-query"
      />

      {/* Fuzzy match results */}
      {ranked.length > 0 && (
        <div className="space-y-1 pt-0.5">
          {/* Best match — highlighted */}
          <button
            type="button"
            onClick={() => pick(best)}
            className="w-full text-left rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 hover:bg-primary/10 transition-colors"
            data-testid="button-best-type-match"
          >
            <div className="flex items-center gap-1.5 mb-0.5">
              <span className="text-[10px] font-semibold tracking-wide text-primary uppercase">
                Closest match
              </span>
            </div>
            <p className="text-sm font-medium">{best.name}</p>
            <p className="text-xs text-muted-foreground">{best.blurb}</p>
          </button>

          {/* Other ranked matches */}
          {others.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => pick(t)}
              className="w-full text-left rounded-lg border px-3 py-2 hover:bg-muted transition-colors"
              data-testid={`button-type-match-${t.id}`}
            >
              <p className="text-sm font-medium">{t.name}</p>
              <p className="text-xs text-muted-foreground">{t.blurb}</p>
            </button>
          ))}
        </div>
      )}

      {/* Browse all — collapsible */}
      {ranked.length === 0 && (
        <div>
          <button
            type="button"
            onClick={() => setBrowseOpen((v) => !v)}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors py-1"
            data-testid="button-browse-project-types"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${browseOpen ? "rotate-180" : ""}`}
            />
            Browse all project types
          </button>
          {browseOpen && (
            <div className="mt-1 space-y-1">
              {PROJECT_TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => pick(t)}
                  className="w-full text-left rounded-lg border px-3 py-2 hover:bg-muted transition-colors"
                  data-testid={`button-browse-type-${t.id}`}
                >
                  <p className="text-sm font-medium">{t.name}</p>
                  <p className="text-xs text-muted-foreground">{t.blurb}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Optional — helps tailor reports and suggestions.
      </p>
    </div>
  );
}

export function ProjectTypeBadge({ typeId }: { typeId?: string | null }) {
  if (!typeId) return null;
  const type = getProjectTypeById(typeId);
  if (!type) return null;
  return (
    <Badge variant="secondary" className="text-[10px] font-normal truncate max-w-[160px]">
      {type.name}
    </Badge>
  );
}

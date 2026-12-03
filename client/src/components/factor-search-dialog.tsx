import { useState, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Search, Check, Info, MapPin } from "lucide-react";
import type { EmissionFactor } from "@shared/schema";
import { activityUnitsCompatible } from "@shared/activity-units";
import { countryName, describeLocation, rankFactorForLocation, type ProjectLocation } from "@shared/locations";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialScope?: 1 | 2 | 3;
  initialScopeCategory?: string;
  initialUnit?: string;
  countryFilter?: string;
  /** Full project location; ranks eGRID subregion / province factors above national ones. */
  location?: ProjectLocation;
  onSelect: (factor: EmissionFactor) => void;
}

const SCOPE_LABELS: Record<number, string> = { 1: "Scope 1", 2: "Scope 2", 3: "Scope 3" };

function unitCompatible(factorUnit: string, activityUnit: string): boolean {
  return activityUnitsCompatible(activityUnit, factorUnit);
}

export function FactorSearchDialog({ open, onOpenChange, initialScope, initialScopeCategory, initialUnit, countryFilter, location, onSelect }: Props) {
  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<number | null>(initialScope ?? null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [bypassCountry, setBypassCountry] = useState(false);
  const { data: factors = [] } = useQuery<EmissionFactor[]>({ queryKey: ["/api/emission-factors"] });

  // Reset bypass when dialog opens/closes
  useEffect(() => {
    if (!open) {
      setBypassCountry(false);
      setSearch("");
    }
  }, [open]);

  const activeCountryFilter = bypassCountry ? null : (countryFilter ?? location?.country ?? null);
  const rankLocation: ProjectLocation = location ?? { country: countryFilter };

  const results = useMemo(() => {
    // Retired library factors remain only for entries that already use them.
    let list = factors.filter(f => f.isActive !== false);

    if (scopeFilter) {
      list = list.filter(f => f.scope === scopeFilter);
    }

    // When a country filter is active, pre-filter to only that country + global factors.
    // "Search all regions" (bypassCountry) disables this entirely.
    if (activeCountryFilter) {
      const code = activeCountryFilter.toUpperCase();
      list = list.filter(f => !f.country || f.country.toUpperCase() === code || f.isCustom);
    }

    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(f =>
        f.activityType?.toLowerCase().includes(q) ||
        f.category?.toLowerCase().includes(q) ||
        f.subcategory?.toLowerCase().includes(q) ||
        f.source?.toLowerCase().includes(q) ||
        f.unit?.toLowerCase().includes(q) ||
        f.region?.toLowerCase().includes(q)
      );
    }

    const scored = list.map(f => {
      let score = 0;
      if (initialScope && f.scope === initialScope) score += 10;
      if (initialUnit && unitCompatible(f.unit, initialUnit)) score += 8;
      if (initialScopeCategory && f.scopeCategory === initialScopeCategory) score += 6;
      if (rankLocation.country) score += Math.max(-20, rankFactorForLocation(f, rankLocation).score) / 5;
      return { f, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 80).map(s => s.f);
  }, [factors, scopeFilter, search, initialScope, initialScopeCategory, initialUnit, activeCountryFilter, rankLocation.country, rankLocation.stateProvince, rankLocation.gridSubregion]);

  const selectedFactor = factors.find(f => f.id === selectedId);

  const handleConfirm = () => {
    if (selectedFactor) {
      onSelect(selectedFactor);
      onOpenChange(false);
      setSelectedId(null);
      setSearch("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) { setSelectedId(null); setSearch(""); } }}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col gap-0 p-0">
        <DialogHeader className="px-5 pt-5 pb-3 border-b">
          <DialogTitle className="text-base">Assign Emission Factor</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5 flex-wrap">
            {activeCountryFilter ? (
              <>
                <MapPin className="h-3 w-3 text-primary shrink-0" />
                <span>Showing factors for <strong className="text-foreground">{describeLocation(rankLocation) || countryName(activeCountryFilter)}</strong>; the closest location match is ranked first.</span>
                <button
                  type="button"
                  onClick={() => { setBypassCountry(true); setSearch(""); }}
                  className="text-primary underline underline-offset-2 text-xs hover:no-underline ml-0.5"
                  data-testid="button-factor-clear-country"
                >
                  Search all regions
                </button>
              </>
            ) : (initialScope || initialUnit)
              ? `Best matches shown first based on scope${initialUnit ? ` and unit (${initialUnit})` : ""}.`
              : "Search and select a published emission factor from the library."}
          </DialogDescription>
        </DialogHeader>

        <div className="px-5 py-3 space-y-2 border-b">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Search by activity type, category, source, region…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-8 h-8 text-sm"
              autoFocus
              data-testid="input-factor-search"
            />
          </div>
          <div className="flex gap-1.5">
            {([null, 1, 2, 3] as (number | null)[]).map(s => (
              <Button
                key={s ?? "all"}
                size="sm"
                variant={scopeFilter === s ? "default" : "outline"}
                className="h-6 text-xs px-2"
                onClick={() => setScopeFilter(s)}
                data-testid={`button-scope-filter-${s ?? "all"}`}
              >
                {s === null ? "All scopes" : SCOPE_LABELS[s]}
              </Button>
            ))}
          </div>
        </div>

        <ScrollArea className="flex-1 min-h-0">
          <div className="px-5 py-2 space-y-1">
            {results.length === 0 && (
              <p className="text-sm text-muted-foreground py-8 text-center">No factors match your search.</p>
            )}
            {results.map(f => (
              <button
                key={f.id}
                onClick={() => setSelectedId(prev => prev === f.id ? null : f.id)}
                className={`w-full text-left rounded-md px-3 py-2 text-sm border transition-colors ${
                  selectedId === f.id
                    ? "border-primary bg-primary/5"
                    : "border-transparent hover:border-border hover:bg-muted/50"
                }`}
                data-testid={`button-factor-${f.id}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-medium text-foreground truncate">{f.activityType}</span>
                      {selectedId === f.id && <Check className="h-3 w-3 text-primary flex-shrink-0" />}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>{f.category}{f.subcategory ? ` › ${f.subcategory}` : ""}</span>
                      {f.region && <span>{f.region}</span>}
                      <span>{f.source} {f.sourceYear}</span>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0 space-y-1">
                    <div className="font-mono text-xs font-semibold text-foreground">
                      {f.co2eFactor} <span className="text-muted-foreground font-normal">{f.unit}</span>
                    </div>
                    <div className="flex gap-1 justify-end">
                      <Badge variant="outline" className="text-[10px] px-1 py-0 h-4">S{f.scope}</Badge>
                      {f.isMarketBased && <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 border-blue-400 text-blue-600">Market</Badge>}
                      <Badge variant="outline" className="text-[10px] px-1 py-0 h-4">{f.gwpSource}</Badge>
                    </div>
                  </div>
                </div>
              </button>
            ))}
            {results.length === 80 && (
              <p className="text-xs text-muted-foreground text-center py-2">Showing top 80 results — search to narrow down.</p>
            )}
          </div>
        </ScrollArea>

        {selectedFactor && (
          <div className="px-5 py-3 border-t bg-muted/30">
            <div className="flex items-start gap-2">
              <Info className="h-3.5 w-3.5 text-primary mt-0.5 flex-shrink-0" />
              <div className="text-xs text-muted-foreground flex-1">
                <span className="font-medium text-foreground">{selectedFactor.activityType}</span>
                {" · "}{selectedFactor.co2eFactor} {selectedFactor.unit}
                {" · "}{selectedFactor.source} {selectedFactor.sourceYear}
                {selectedFactor.methodology && <span className="block mt-0.5 italic">{selectedFactor.methodology}</span>}
              </div>
              <Button size="sm" className="h-7 text-xs" onClick={handleConfirm} data-testid="button-confirm-factor">
                Apply factor
              </Button>
            </div>
          </div>
        )}

        {!selectedFactor && (
          <div className="px-5 py-3 border-t flex justify-end">
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

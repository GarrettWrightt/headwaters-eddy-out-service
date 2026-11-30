import type { EmissionEntry, EmissionFactor } from "@shared/schema";
import { describeHistoricalBasis } from "@shared/applied-factor";

export function HistoricalCalculations({ entries, factors }: { entries: EmissionEntry[]; factors?: EmissionFactor[] }) {
  if (!entries.length) return null;
  return <section className="space-y-3 rounded-md border bg-card p-6" data-testid="historical-calculations">
    <h3 className="font-semibold">Historical calculation basis by entry</h3>
    <p className="text-xs text-muted-foreground">Saved factor versions and conversion details. Legacy records have incomplete historical metadata; current library records are not proof of the original calculation.</p>
    {entries.map(entry => <div key={entry.id} className="space-y-1 border-t pt-3 text-xs [overflow-wrap:anywhere]">
      <p className="font-medium">{entry.description}</p>
      <p className="text-muted-foreground">{describeHistoricalBasis(entry, factors?.find(f => f.id === entry.emissionFactorId))}</p>
    </div>)}
  </section>;
}

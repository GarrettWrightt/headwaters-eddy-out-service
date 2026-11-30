import React from "react";
import type { EmissionEntry, EmissionFactor } from "@shared/schema";
import { resolveAppliedFactor, type FactorRequestState } from "@shared/applied-factor";
import { activityDenominator } from "@shared/activity-units";
import { Badge } from "@/components/ui/badge";

const number = (value: number) => typeof value === "number" && Number.isFinite(value) ? value.toLocaleString(undefined, { maximumSignificantDigits: 10 }) : "Not recorded";
export function AppliedFactorDetails({ entry, factor, factorState = "success" }: {
  entry: EmissionEntry; factor?: EmissionFactor; factorState?: FactorRequestState;
}) {
  const applied = resolveAppliedFactor(entry, factor, factorState);
  const value = typeof entry.totalCo2e === "number" && Number.isFinite(entry.totalCo2e) ? `${number(entry.totalCo2e)} kgCO2e` : "Emissions total not recorded";
  const kindLabel = { catalog: (applied.basis === "snapshot" ? applied.customLibrary : factor?.isCustom) ? "Custom library factor" : "Catalog factor", custom: "Custom factor", guided: "Guided estimate", direct: "Direct emissions total", unknown: "Basis not recorded" }[applied.kind];
  return <section className="min-w-0 space-y-3 rounded-md border bg-muted/20 p-3 text-sm break-words" data-testid="applied-factor-details">
    <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">Applied factor and calculation</h3><Badge variant="outline">{kindLabel}</Badge></div>
    <p className="font-medium" data-testid="applied-factor-name">{applied.name}</p>
    {applied.notice && <p className="text-xs text-muted-foreground" role={applied.state === "loading" ? "status" : undefined}>{applied.notice}</p>}
    <dl className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
      <div><dt className="text-xs text-muted-foreground">Saved activity</dt><dd>{applied.kind === "direct" ? "Pre-calculated total; activity placeholder is not used" : `${number(entry.activityData)} ${entry.activityUnit}`}</dd></div>
      <div><dt className="text-xs text-muted-foreground">{applied.kind === "direct" ? "Supplied emissions" : applied.basis === "linked-library" ? "Linked value (no historical snapshot)" : "Applied factor value and unit"}</dt><dd data-testid="applied-factor-value">{applied.value == null ? "Not available" : applied.kind === "direct" ? `${number(applied.value)} ${applied.unit}` : `${number(applied.value)} kgCO2e/${activityDenominator(applied.unit || "")}`}</dd></div>
      <div><dt className="text-xs text-muted-foreground">{applied.basis === "linked-library" ? "Linked source / year" : "Recorded source / year"}</dt><dd>{applied.source}{applied.year && !applied.source.endsWith(applied.year) ? ` · ${applied.year}` : ""}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Geography</dt><dd>{applied.geography}</dd></div>
      <div><dt className="text-xs text-muted-foreground">GWP basis</dt><dd>{applied.gwp || entry.gwpSource || "Not recorded"}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Original factor ID / version</dt><dd className="[overflow-wrap:anywhere]">{applied.basis === "snapshot" ? `${applied.factorId || "Not applicable"} / ${applied.factorVersion || "Not applicable"}` : "No historical version recorded"}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Scope 2 reporting method</dt><dd>{entry.scope === 2 ? applied.approach : "Not applicable to this scope"}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Saved emissions result</dt><dd className="font-medium" data-testid="applied-factor-result">{value}</dd></div>
    </dl>
    {applied.conversionError ? <p role="alert" className="text-xs text-amber-800 dark:text-amber-300">{applied.conversionError} Inspect the original source; this screen has not changed the saved total.</p>
      : applied.activityQuantity != null && applied.value != null && <p className="rounded border bg-background p-2 font-mono text-xs" data-testid="applied-factor-equation">
        {number(entry.activityData)} {entry.activityUnit} → {number(applied.activityQuantity)} {applied.activityUnit} × {number(applied.value)} kgCO2e/{applied.activityUnit}{applied.split < 1 ? ` × ${number(applied.split * 100)}% allocation` : ""} = {number(applied.expectedKg!)} kgCO2e{applied.basis === "linked-library" ? " (comparison using the current linked record, not proof of the original calculation)" : " (recalculated from saved basis)"}
      </p>}
    {applied.kind === "direct" && applied.expectedKg != null && <p className="text-xs text-muted-foreground">Supplied total converted to kgCO2e{applied.split < 1 ? ` and allocated at ${number(applied.split * 100)}%` : ""}: {number(applied.expectedKg)} kgCO2e. No new factor was applied.</p>}
    <p className="text-xs text-muted-foreground">Data quality: {entry.dataQuality || "not recorded"} · Manual sign-off: {(entry.verificationStatus || "unverified").replace(/_/g, " ")}. An estimate or pending manual sign-off is not automatically a calculation error.</p>
    {entry.calculationMethod && <details className="text-xs"><summary className="cursor-pointer font-medium">Original saved calculation record</summary><p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere] text-muted-foreground">{entry.calculationMethod}</p></details>}
  </section>;
}

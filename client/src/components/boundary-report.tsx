import React from "react";
import { boundaryReportLines, type InventoryBoundary } from "@shared/inventory-boundary";

export function BoundaryReport({ boundary }: { boundary?: InventoryBoundary | null }) {
  return <section className="space-y-2 rounded-md border p-4 print:break-inside-avoid" data-testid="report-inventory-boundary">
    <h2 className="text-lg font-semibold">Reporting boundary and exclusions</h2>
    {boundaryReportLines(boundary).map((line, i) => <p key={i} className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{line}</p>)}
  </section>;
}

import { useQuery } from "@tanstack/react-query";
import type { Project, EmissionEntry, EmissionFactor } from "@shared/schema";
import type { ProjectVerificationReport } from "@shared/verification";
import { buildInventoryWorkflow, buildSetupSteps } from "@/lib/inventory-workflow";

type QueryFlags = { isError: boolean; isPending: boolean; isFetching: boolean };
const loadState = (q: QueryFlags) =>
  q.isError ? ("error" as const) : q.isPending || q.isFetching ? ("loading" as const) : ("success" as const);

/**
 * One inventory's setup model and ordered steps, derived from the already-cached
 * entry, verification and factor queries. Shared by the stepper and the sign-off
 * panel so progress and readiness read from the same place.
 */
export function useInventorySetup(project: Project) {
  const entries = useQuery<EmissionEntry[]>({ queryKey: ["/api/projects", project.id, "entries"], staleTime: 30_000 });
  const checks = useQuery<ProjectVerificationReport>({ queryKey: ["/api/projects", project.id, "verification"], staleTime: 30_000 });
  const factors = useQuery<EmissionFactor[]>({ queryKey: ["/api/emission-factors"] });
  const model = buildInventoryWorkflow({
    project,
    entries: entries.data, entriesState: loadState(entries),
    report: checks.data, checksState: loadState(checks),
    factors: factors.data, factorState: loadState(factors),
  });
  const steps = buildSetupSteps({
    project, records: model.records, entriesKnown: model.entriesKnown,
    boundary: (project.inventoryBoundary ?? {}) as Record<string, { status: string }>,
    checksAvailable: model.checksAvailable, errors: model.errors,
  });
  return { model, steps };
}

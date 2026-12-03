import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowUpRight, ClipboardList, Loader2, Truck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { UpgradePath } from "@shared/upgrade-paths";

const t = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 0 });

/** Where better data would move the inventory most, with the request that gets it. */
export function UpgradeCard({ projectId, locked }: { projectId: string; locked: boolean }) {
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const key = [`/api/projects/${projectId}/upgrades`];
  const { data = [] } = useQuery<UpgradePath[]>({ queryKey: key });
  const act = useMutation({
    mutationFn: async (u: UpgradePath) => u.action === "data_task"
      ? (await apiRequest("POST", `/api/projects/${projectId}/data-tasks`, u.task)).json()
      : (await apiRequest("POST", `/api/projects/${projectId}/supplier-requests`, { supplierName: u.supplierName, replacesEntryId: u.entryId })).json(),
    onSuccess: (_d, u) => {
      for (const k of [key, ["/api/projects", projectId, "data-tasks"], ["/api/projects", projectId, "supplier-requests"], ["/api/inbox"]]) queryClient.invalidateQueries({ queryKey: k });
      toast({ title: u.action === "data_task" ? "Data request created" : "Supplier request created", description: u.action === "data_task" ? "Add the person and email on Data collection to send it." : "Copy the link or add the supplier's email on Supplier data." });
    },
    onError: (e: Error) => toast({ title: "Could not create the request", description: e.message, variant: "destructive" }),
  });
  if (!data.length) return null;
  return (
    <Card data-testid="card-upgrades">
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2"><ArrowUpRight className="h-4 w-4 text-primary" /> Upgrade your estimates</CardTitle>
        <CardDescription>The entries where better data changes the result most, and the request that gets it.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {data.map((u) => (
          <div key={u.entryId} className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
            <div className="flex-1 min-w-[220px]">
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{u.description}</span><span className="text-xs text-muted-foreground">{t(u.tco2e)} tCO2e</span></div>
              <p className="text-xs text-muted-foreground mt-0.5"><Badge variant="outline" className="mr-1">{u.from}</Badge>→ <span className="text-foreground">{u.to}</span>. {u.why}</p>
            </div>
            {canWrite && (
              <Button size="sm" variant="outline" className="gap-1" disabled={act.isPending || locked} onClick={() => act.mutate(u)} data-testid={`button-upgrade-${u.entryId}`}>
                {act.isPending && act.variables?.entryId === u.entryId ? <Loader2 className="h-3 w-3 animate-spin" /> : u.action === "data_task" ? <ClipboardList className="h-3 w-3" /> : <Truck className="h-3 w-3" />}
                {u.action === "data_task" ? "Request data" : "Ask supplier"}
              </Button>
            )}
          </div>
        ))}
        <p className="text-xs text-muted-foreground">Requests land on <Link href={`/projects/${projectId}/data-collection`} className="underline">Data collection</Link> and <Link href={`/projects/${projectId}/suppliers`} className="underline">Supplier data</Link>, where you add who to send them to.</p>
      </CardContent>
    </Card>
  );
}

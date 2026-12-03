import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Copy, Loader2, Plug, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";

interface Feed { id: string; name: string; active: boolean; recordCount: number; lastReceivedAt: string | null; token: string; url: string }

/** Automated feeds: a token any system (a script, Zapier, a utility webhook) can POST activity rows to. */
export function FeedsCard({ projectId }: { projectId: string }) {
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const key = [`/api/projects/${projectId}/ingestion-sources`];
  const { data: feeds = [] } = useQuery<Feed[]>({ queryKey: key, enabled: !!projectId });
  const [name, setName] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${projectId}/ingestion-sources`, { name })).json(),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: key }); setName(""); toast({ title: "Feed created", description: "Copy the URL into the system that will send data." }); },
    onError: (e: Error) => toast({ title: "Could not create feed", description: e.message, variant: "destructive" }),
  });
  const remove = useMutation({ mutationFn: async (id: string) => apiRequest("DELETE", `/api/ingestion-sources/${id}`), onSuccess: () => queryClient.invalidateQueries({ queryKey: key }) });
  const copy = async (f: Feed) => { try { await navigator.clipboard.writeText(f.url); setCopied(f.id); setTimeout(() => setCopied(null), 1500); } catch { toast({ title: "Copy this URL", description: f.url }); } };
  if (!projectId) return null;
  return (
    <Card data-testid="card-feeds">
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2"><Plug className="h-4 w-4 text-primary" /> Automated feeds</CardTitle>
        <CardDescription>Create a secure URL and any system can push activity data straight into this inventory: a script, a scheduled export, Zapier, or a utility or meter webhook. POST JSON rows with an emission factor or a direct tCO2e figure.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {canWrite && (
          <div className="flex gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Utility API, Fleet telematics" data-testid="input-feed-name" />
            <Button disabled={!name.trim() || create.isPending} onClick={() => create.mutate()} data-testid="button-create-feed">{create.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Create feed</Button>
          </div>
        )}
        {feeds.map((f) => (
          <div key={f.id} className="rounded-md border p-3 space-y-1.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{f.name}</span>
              <Badge variant="outline">{f.recordCount} rows received</Badge>
              {f.lastReceivedAt && <span className="text-xs text-muted-foreground">last {new Date(f.lastReceivedAt).toLocaleDateString()}</span>}
              {canWrite && <Button size="icon" variant="ghost" className="h-7 w-7 ml-auto" onClick={() => remove.mutate(f.id)} aria-label="Delete feed"><Trash2 className="h-3.5 w-3.5" /></Button>}
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 truncate rounded bg-muted px-2 py-1 text-xs">{f.url}</code>
              <Button size="sm" variant="outline" className="h-7 gap-1" onClick={() => copy(f)}>{copied === f.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} Copy</Button>
            </div>
          </div>
        ))}
        {feeds.length > 0 && (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">How to send data</summary>
            <pre className="mt-2 overflow-x-auto rounded bg-muted p-2">{`curl -X POST <feed-url> \\
  -H "Content-Type: application/json" \\
  -d '{"rows":[
    {"description":"March electricity","scope":2,
     "scopeCategory":"purchased_electricity",
     "activityData":12000,"activityUnit":"kWh",
     "emissionFactorId":"<factor-id>"},
    {"description":"Flight","scope":3,"directCo2e":1.8,
     "directCo2eUnit":"tCO2e"}
  ]}'`}</pre>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

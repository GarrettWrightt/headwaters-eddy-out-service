import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Eye, Link2, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { ProjectShare } from "@shared/schema";

type Row = ProjectShare & { link: string; state: "active" | "revoked" | "expired" };

/** Create, copy and revoke read-only client links for one inventory. */
export function ShareDialog({ projectId, open, onOpenChange }: { projectId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const key = ["/api/projects", projectId, "shares"];
  const { data: rows = [] } = useQuery<Row[]>({ queryKey: key, enabled: open });
  const [label, setLabel] = useState("");
  const [expires, setExpires] = useState("30");
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (row: Row) => {
    try { await navigator.clipboard.writeText(row.link); setCopied(row.id); setTimeout(() => setCopied(null), 1500); }
    catch { toast({ title: "Copy this link", description: row.link }); }
  };
  const create = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${projectId}/shares`, { label, expiresInDays: expires === "never" ? "" : expires })).json() as Promise<Row>,
    onSuccess: (row) => { queryClient.invalidateQueries({ queryKey: key }); setLabel(""); copy(row); toast({ title: "Link created and copied" }); },
    onError: (e: Error) => toast({ title: "Could not create link", description: e.message, variant: "destructive" }),
  });
  const revoke = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/shares/${id}/revoke`, {})).json(),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: key }); toast({ title: "Link turned off" }); },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Link2 className="h-5 w-5" /> Share with client</DialogTitle>
          <DialogDescription>
            A read-only summary with your branding: totals, scopes, largest sources, data quality and disclosure readiness.
            It never shows evidence files, notes or the audit trail. Clients need no account.
          </DialogDescription>
        </DialogHeader>

        {canWrite && (
          <div className="grid gap-3 sm:grid-cols-[1fr_9rem_auto] sm:items-end">
            <div className="space-y-1"><Label>Label</Label><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. CFO review" data-testid="input-share-label" /></div>
            <div className="space-y-1">
              <Label>Expires</Label>
              <Select value={expires} onValueChange={setExpires}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">In 7 days</SelectItem>
                  <SelectItem value="30">In 30 days</SelectItem>
                  <SelectItem value="90">In 90 days</SelectItem>
                  <SelectItem value="never">Never</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button onClick={() => create.mutate()} disabled={create.isPending} data-testid="button-create-share">{create.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Create link</Button>
          </div>
        )}

        <div className="space-y-2 max-h-72 overflow-y-auto">
          {rows.length === 0 && <p className="text-sm text-muted-foreground">No links yet.</p>}
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
              <span className="font-medium truncate max-w-[10rem]">{r.label || "Client link"}</span>
              <Badge variant={r.state === "active" ? "default" : "outline"}>{r.state === "active" ? "Active" : r.state === "revoked" ? "Turned off" : "Expired"}</Badge>
              <span className="text-xs text-muted-foreground inline-flex items-center gap-1"><Eye className="h-3 w-3" />{r.viewCount}</span>
              {r.expiresAt && r.state === "active" && <span className="text-xs text-muted-foreground">until {new Date(r.expiresAt).toLocaleDateString()}</span>}
              {r.state === "active" && (
                <span className="ml-auto flex gap-1">
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => copy(r)} aria-label="Copy link">{copied === r.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}</Button>
                  <Button asChild size="icon" variant="ghost" className="h-7 w-7"><a href={r.link} target="_blank" rel="noopener noreferrer" aria-label="Open link"><ExternalLink className="h-3.5 w-3.5" /></a></Button>
                  {canWrite && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => revoke.mutate(r.id)}>Turn off</Button>}
                </span>
              )}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

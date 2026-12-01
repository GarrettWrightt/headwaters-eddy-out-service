import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { LayoutTemplate, Loader2, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";

interface Tpl { id: string; name: string; description: string | null; builtin: boolean; counts: { boundary: number; dataTasks: number; reductionActions: number } }

/** Apply a saved or built-in inventory setup, or save this project's setup for the next client. */
export function TemplatesDialog({ projectId, open, onOpenChange, locked }: { projectId: string; open: boolean; onOpenChange: (o: boolean) => void; locked: boolean }) {
  const { toast } = useToast();
  const { canWrite } = useAuth();
  const { data: templates = [] } = useQuery<Tpl[]>({ queryKey: ["/api/templates"], enabled: open });
  const [name, setName] = useState("");
  const refreshProject = () => queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(`/api/projects/${projectId}`) || (q.queryKey[0] === "/api/projects" && q.queryKey[1] === projectId) });
  const apply = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/projects/${projectId}/apply-template`, { templateId: id })).json(),
    onSuccess: (c: { boundary: number; dataTasks: number; reductionActions: number }) => {
      refreshProject();
      toast({ title: "Template applied", description: `${c.boundary} screening decisions, ${c.dataTasks} data requests and ${c.reductionActions} reduction ideas added. Existing items were kept.` });
      onOpenChange(false);
    },
    onError: (e: Error) => toast({ title: "Could not apply", description: e.message, variant: "destructive" }),
  });
  const save = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${projectId}/templates`, { name })).json(),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/templates"] }); setName(""); toast({ title: "Saved as a template" }); },
    onError: (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/templates/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/templates"] }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><LayoutTemplate className="h-5 w-5" /> Templates</DialogTitle>
          <DialogDescription>Start a client from a setup you trust: Scope 3 screening decisions, data requests and reduction ideas. Applying never overwrites what the project already has.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 max-h-[22rem] overflow-y-auto">
          {templates.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
              <div className="flex-1 min-w-[220px]">
                <div className="flex items-center gap-2"><span className="font-medium">{t.name}</span>{t.builtin && <Badge variant="secondary">Starter</Badge>}</div>
                {t.description && <p className="text-xs text-muted-foreground">{t.description}</p>}
                <p className="text-xs text-muted-foreground">{t.counts.boundary} screening decisions · {t.counts.dataTasks} data requests · {t.counts.reductionActions} reduction ideas</p>
              </div>
              {canWrite && <Button size="sm" disabled={apply.isPending || locked} onClick={() => apply.mutate(t.id)} data-testid={`button-apply-template-${t.id}`}>{apply.isPending && apply.variables === t.id && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}Apply</Button>}
              {canWrite && !t.builtin && <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove.mutate(t.id)} aria-label={`Delete ${t.name}`}><Trash2 className="h-3.5 w-3.5" /></Button>}
            </div>
          ))}
        </div>
        {canWrite && (
          <div className="border-t pt-3 space-y-1.5">
            <Label>Save this project's setup as a template</Label>
            <div className="flex gap-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mid-size manufacturer" data-testid="input-template-name" />
              <Button variant="outline" disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>Save</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy, KeyRound, Loader2, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";

interface Access { users: Array<{ id: string; username: string; email: string | null }>; pending: Array<{ id: string; email: string; expiresAt: string }> }

/** Invite this client's contacts to a portal that shows only their own inventories. */
export function PortalAccessCard({ clientId, clientName }: { clientId: string; clientName: string }) {
  const { toast } = useToast();
  const { isAdmin } = useAuth();
  const key = [`/api/clients/${clientId}/portal-users`];
  const { data } = useQuery<Access>({ queryKey: key });
  const [email, setEmail] = useState("");
  const invite = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/clients/${clientId}/portal-invite`, { email })).json() as Promise<{ inviteUrl: string; emailed: boolean }>,
    onSuccess: async (r) => {
      queryClient.invalidateQueries({ queryKey: key }); setEmail("");
      let copied = false;
      if (!r.emailed) { try { await navigator.clipboard.writeText(r.inviteUrl); copied = true; } catch { /* shown below */ } }
      toast({ title: r.emailed ? "Invitation sent" : "Invitation created", description: r.emailed ? undefined : copied ? "Link copied. Send it to your client." : r.inviteUrl });
    },
    onError: (e: Error) => toast({ title: "Could not invite", description: e.message, variant: "destructive" }),
  });
  const revoke = useMutation({
    mutationFn: async (userId: string) => apiRequest("DELETE", `/api/clients/${clientId}/portal-users/${userId}`),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: key }); toast({ title: "Portal access removed" }); },
  });
  return (
    <Card data-testid="card-portal-access">
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2"><KeyRound className="h-4 w-4 text-primary" /> Client portal</CardTitle>
        <CardDescription>Give {clientName}'s team their own login: inventories by year, disclosure PDFs and your data requests. They see this client only, never your other clients, and portal logins do not use team seats.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isAdmin && (
          <div className="flex gap-2">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@client.com" data-testid="input-portal-email" />
            <Button disabled={!email.includes("@") || invite.isPending} onClick={() => invite.mutate()} data-testid="button-portal-invite">{invite.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Invite</Button>
          </div>
        )}
        {(data?.users.length ?? 0) + (data?.pending.length ?? 0) === 0 && <p className="text-sm text-muted-foreground">No one has portal access yet.</p>}
        {data?.users.map((u) => (
          <div key={u.id} className="flex items-center justify-between gap-2 text-sm rounded-md border p-2">
            <span>{u.email ?? u.username}</span>
            {isAdmin && <Button size="sm" variant="ghost" className="h-7 gap-1" onClick={() => revoke.mutate(u.id)}><Trash2 className="h-3.5 w-3.5" /> Remove</Button>}
          </div>
        ))}
        {data?.pending.map((i) => (
          <div key={i.id} className="flex items-center justify-between gap-2 text-sm rounded-md border border-dashed p-2 text-muted-foreground">
            <span>{i.email} · invited, expires {new Date(i.expiresAt).toLocaleDateString()}</span>
            <Copy className="h-3.5 w-3.5 opacity-0" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

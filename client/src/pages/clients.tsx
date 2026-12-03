import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Medallion } from "@/components/ui/medallion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Label } from "@/components/ui/label";
import { Plus, Search, Users, ArrowRight, Building2, Trash2, AlertCircle, Lock } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Client } from "@shared/schema";
import { PLAN_TIERS, PLAN_LIMITS, PLAN_NAMES, type PlanTier } from "@shared/plan-tiers";

export default function Clients() {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [deleteClient, setDeleteClient] = useState<Client | null>(null);
  const [formError, setFormError] = useState("");
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { canWrite, isAdmin } = useAuth();

  const { data: clients, isLoading } = useQuery<Client[]>({
    queryKey: ["/api/clients"],
  });

  const { data: subData } = useQuery<{
    planTier: string;
    subscriptionStatus: string;
    clientsCreatedTotal: number;
  }>({
    queryKey: ["/api/billing/subscription"],
  });

  const planTier = (subData?.planTier ?? PLAN_TIERS.FREE) as PlanTier;
  const maxClients = PLAN_LIMITS[planTier]?.maxClients ?? Infinity;
  const slotsUsed = subData?.clientsCreatedTotal ?? 0;
  const hasClientCap = maxClients !== Infinity;
  const atClientCap = hasClientCap && slotsUsed >= maxClients;

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/clients/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      setDeleteClient(null);
      toast({ title: "Client deleted" });
    },
    onError: (err: Error) => {
      toast({ title: "Error deleting client", description: err.message, variant: "destructive" });
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: Partial<Client>) => {
      const res = await apiRequest("POST", "/api/clients", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      setOpen(false);
      setFormError("");
      toast({ title: "Client created successfully" });
      import("@/lib/analytics").then(({ trackEvent }) => trackEvent("client_created"));
    },
    onError: (err: Error) => {
      setFormError(err.message || "Failed to create client. Please check your inputs.");
    },
  });

  const filtered = clients?.filter((c) =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.industry?.toLowerCase().includes(search.toLowerCase()) ||
    c.country?.toLowerCase().includes(search.toLowerCase())
  );

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError("");
    const formData = new FormData(e.currentTarget);
    const name = formData.get("name") as string;
    if (!name?.trim()) {
      setFormError("Client name is required.");
      return;
    }
    createMutation.mutate({
      name,
      industry: formData.get("industry") as string || undefined,
      country: formData.get("country") as string || undefined,
      contactEmail: formData.get("contactEmail") as string || undefined,
      contactName: formData.get("contactName") as string || undefined,
      notes: formData.get("notes") as string || undefined,
    });
  };

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[1400px] mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-clients-title">Clients</h1>
          <p className="text-muted-foreground mt-1">Manage your sustainability consulting clients</p>
          {hasClientCap && (
            <p
              className={`text-sm mt-1 font-medium ${atClientCap ? "text-destructive" : "text-muted-foreground"}`}
              data-testid="text-client-slot-usage"
            >
              {slotsUsed} of {maxClients} client slots used
              {atClientCap && " — limit reached"}
            </p>
          )}
        </div>
        {canWrite && (
          atClientCap ? (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>
                    <Button disabled data-testid="button-add-client">
                      <Lock className="h-4 w-4 mr-1" /> Add Client
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  You've used all {maxClients} client slots on the {PLAN_NAMES[planTier]} plan. Upgrade to add more clients.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ) : (
          <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setFormError(""); }}>
          <DialogTrigger asChild>
            <Button data-testid="button-add-client">
              <Plus className="h-4 w-4 mr-1" /> Add Client
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add New Client</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && (
                <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2.5" data-testid="text-client-form-error">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {formError}
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="name">Client Name *</Label>
                <Input id="name" name="name" data-testid="input-client-name" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="industry">Industry</Label>
                  <Input id="industry" name="industry" data-testid="input-client-industry" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="country">Country</Label>
                  <Input id="country" name="country" data-testid="input-client-country" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="contactName">Contact Name</Label>
                  <Input id="contactName" name="contactName" data-testid="input-client-contact-name" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="contactEmail">Contact Email</Label>
                  <Input id="contactEmail" name="contactEmail" type="email" data-testid="input-client-contact-email" />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="notes">Notes</Label>
                <Textarea id="notes" name="notes" data-testid="input-client-notes" />
              </div>
              <Button type="submit" className="w-full" disabled={createMutation.isPending} data-testid="button-submit-client">
                {createMutation.isPending ? "Creating..." : "Create Client"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
          )
        )}
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search clients..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
          data-testid="input-search-clients"
        />
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Card key={i}><CardContent className="p-6"><Skeleton className="h-24 w-full" /></CardContent></Card>
          ))}
        </div>
      ) : !filtered?.length ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Medallion icon={Users} tone="forest" size="lg" className="mb-4 scale-125" />
            <h3 className="text-lg font-medium mb-1">
              {search ? "No clients found" : "No clients yet"}
            </h3>
            <p className="text-sm text-muted-foreground mb-4">
              {search ? "Try adjusting your search." : "Add your first client to get started."}
            </p>
            {!search && canWrite && (
              atClientCap ? (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span tabIndex={0}>
                        <Button disabled data-testid="button-add-first-client">
                          <Lock className="h-4 w-4 mr-1" /> Add Client
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      You've used all {maxClients} client slots on the {PLAN_NAMES[planTier]} plan. Upgrade to add more clients.
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ) : (
                <Button onClick={() => setOpen(true)} data-testid="button-add-first-client">
                  <Plus className="h-4 w-4 mr-1" /> Add Client
                </Button>
              )
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((client) => (
            <Card
              key={client.id}
              className="cursor-pointer hover-elevate group"
              onClick={() => navigate(`/clients/${client.id}`)}
              data-testid={`card-client-${client.id}`}
            >
              <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 shrink-0">
                    <Building2 className="h-4 w-4 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="text-base truncate">{client.name}</CardTitle>
                    {client.industry && (
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">{client.industry}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {isAdmin && <Button
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteClient(client);
                    }}
                    data-testid={`button-delete-client-${client.id}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>}
                  <ArrowRight className="h-4 w-4 text-muted-foreground mt-0.5" />
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {client.country && <Badge variant="secondary" className="text-xs">{client.country}</Badge>}
                  {client.contactName && (
                    <span className="text-xs text-muted-foreground">{client.contactName}</span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <AlertDialog open={!!deleteClient} onOpenChange={(v) => { if (!v) setDeleteClient(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete client?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>
                  <strong>{deleteClient?.name}</strong> and all their projects and emission entries will be
                  permanently deleted. This cannot be undone.
                </p>
                {hasClientCap && (
                  <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-700 dark:text-amber-400" data-testid="text-delete-client-slot-warning">
                    <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                    <span>
                      <strong>Your {PLAN_NAMES[planTier]} plan slot will not be freed.</strong>{" "}
                      Deleted clients still count toward your {maxClients}-client limit for the year.
                      You currently have {slotsUsed} of {maxClients} slots used.
                    </span>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-client">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteClient && deleteMutation.mutate(deleteClient.id)}
              disabled={deleteMutation.isPending}
              data-testid="button-confirm-delete-client"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete Client"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

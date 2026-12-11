import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { CalendarClock, AlertCircle, ArrowRight, BellRing, CheckCircle2, Clock, FileCheck2, Inbox as InboxIcon, Link2, RefreshCw, Truck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { InboxItem, InboxKind } from "@shared/inbox";

const ICON: Record<InboxKind, typeof InboxIcon> = {
  task_answered: CheckCircle2, task_overdue: AlertCircle, task_due_soon: Clock,
  supplier_responded: Truck, supplier_waiting: Truck, approval_needed: FileCheck2,
  recalculation: RefreshCw, share_expiring: Link2, not_started: BellRing, compliance_overdue: CalendarClock, compliance_due: CalendarClock,
};
const PRIORITY = {
  high: { label: "Do now", className: "border-red-300 text-red-800 bg-red-50 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900" },
  medium: { label: "This week", className: "border-amber-300 text-amber-800 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900" },
  low: { label: "When you can", className: "text-muted-foreground" },
} as const;

/** One list of what needs attention across every client, most urgent first. */
export default function Inbox() {
  const { data, isLoading, isError, refetch, isFetching } = useQuery<{ items: InboxItem[] }>({ queryKey: ["/api/inbox"], refetchOnMount: "always", refetchOnWindowFocus: true, staleTime: 0 });
  const [client, setClient] = useState<string | null>(null);
  const clients = useMemo(() => [...new Set((data?.items ?? []).map((i) => i.clientName ?? "No client"))].sort(), [data]);
  const items = (data?.items ?? []).filter((i) => !client || (i.clientName ?? "No client") === client);

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><InboxIcon className="h-6 w-6 text-primary" /> Inbox</h1>
          <p className="text-muted-foreground mt-1 max-w-2xl">Everything waiting on you across all clients: answers to review, overdue data, supplier responses, approvals and flags. Items clear themselves once handled.</p>
        </div>
        <Button variant="outline" size="sm" className="gap-1" onClick={() => refetch()} disabled={isFetching}><RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Refresh</Button>
      </div>

      {clients.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={client ? "outline" : "default"} className="h-8 rounded-full" onClick={() => setClient(null)}>All ({data?.items.length ?? 0})</Button>
          {clients.map((c) => (
            <Button key={c} size="sm" variant={client === c ? "default" : "outline"} className="h-8 rounded-full" onClick={() => setClient(c)}>
              {c} ({data!.items.filter((i) => (i.clientName ?? "No client") === c).length})
            </Button>
          ))}
        </div>
      )}

      {isLoading && <Skeleton className="h-40" />}
      {!isLoading && isError && (
        <Card><CardContent className="py-12 text-center space-y-3" data-testid="inbox-error">
          <AlertCircle className="h-10 w-10 text-red-600 dark:text-red-400 mx-auto" />
          <p className="font-medium">We couldn't load your inbox.</p>
          <p className="text-sm text-muted-foreground">Something went wrong fetching what needs you. This is a loading problem, not an empty inbox.</p>
          <Button variant="outline" className="gap-1" onClick={() => refetch()} disabled={isFetching} data-testid="button-inbox-retry"><RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Try again</Button>
        </CardContent></Card>
      )}
      {!isLoading && !isError && items.length === 0 && (
        <Card><CardContent className="py-12 text-center space-y-2">
          <CheckCircle2 className="h-10 w-10 text-primary mx-auto" />
          <p className="font-medium">Nothing needs you right now.</p>
          <p className="text-sm text-muted-foreground">New answers, overdue requests and approvals will appear here.</p>
        </CardContent></Card>
      )}
      <div className="space-y-2">
        {items.map((i) => {
          const Icon = ICON[i.kind];
          return (
            <Link key={i.id} href={i.href} className="block" data-testid={`inbox-item-${i.id}`}>
              <Card className="transition-colors hover:bg-muted/40">
                <CardContent className="py-3 flex items-start gap-3">
                  <Icon className={`h-5 w-5 mt-0.5 shrink-0 ${i.priority === "high" ? "text-red-600 dark:text-red-400" : i.priority === "medium" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{i.title}</span>
                      <Badge variant="outline" className={PRIORITY[i.priority].className}>{PRIORITY[i.priority].label}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">{i.detail}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{i.clientName ? `${i.clientName} · ` : ""}{i.projectName}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 mt-1 text-muted-foreground shrink-0" />
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

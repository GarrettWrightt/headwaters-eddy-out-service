import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight, CalendarDays, CheckCircle2, ListChecks } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { InboxItem, InboxPriority } from "@shared/inbox";
import type { CalendarItem } from "@shared/calendar";

const PRIORITY: Record<InboxPriority, { label: string; dot: string }> = {
  high: { label: "Do now", dot: "bg-red-500" },
  medium: { label: "This week", dot: "bg-amber-500" },
  low: { label: "When you can", dot: "bg-muted-foreground" },
};

function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * The single most useful thing to do next, pulled from the action inbox, with a
 * forward look at the nearest upcoming date from the upload calendar. It reuses
 * the same endpoints the inbox and calendar pages do, so it never drifts from them.
 */
export function WhatsNext() {
  const { data: inbox, isLoading: inboxLoading } = useQuery<{ items: InboxItem[]; counts: { high: number; total: number } }>({ queryKey: ["/api/inbox"] });
  const { data: calendar, isLoading: calLoading } = useQuery<{ items: CalendarItem[] }>({ queryKey: ["/api/calendar"] });

  if (inboxLoading || calLoading) return <Skeleton className="h-28 w-full" data-testid="whats-next-loading" />;

  const actions = inbox?.items ?? [];
  const [headline, ...rest] = actions;
  const more = rest.slice(0, 2);
  // Look ahead to the next date that is not already shouting in the inbox.
  const nextDate = (calendar?.items ?? []).find((i) => i.tone === "soon" || i.tone === "upcoming");

  return (
    <Card data-testid="card-whats-next">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ListChecks className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold tracking-tight">What&rsquo;s next</h2>
          {actions.length > 0 && <span className="text-xs text-muted-foreground">{actions.length} open</span>}
        </div>

        {headline ? (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full shrink-0 ${PRIORITY[headline.priority].dot}`} />
                  <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{PRIORITY[headline.priority].label}</span>
                </div>
                <p className="font-medium leading-snug" data-testid="whats-next-headline">{headline.title}</p>
                <p className="text-xs text-muted-foreground line-clamp-2">
                  {headline.clientName ? `${headline.clientName} · ` : ""}{headline.projectName} · {headline.detail}
                </p>
              </div>
              <Button asChild size="sm" className="shrink-0 gap-1">
                <Link href={headline.href} data-testid="whats-next-cta">Do it <ArrowRight className="h-3.5 w-3.5" /></Link>
              </Button>
            </div>

            {more.length > 0 && (
              <ul className="space-y-1.5 border-t pt-3">
                {more.map((it) => (
                  <li key={it.id}>
                    <Link href={it.href} className="flex items-center gap-2 text-sm hover:underline" data-testid={`whats-next-item-${it.id}`}>
                      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${PRIORITY[it.priority].dot}`} />
                      <span className="truncate">{it.title}</span>
                      <span className="text-xs text-muted-foreground truncate">· {it.projectName}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {actions.length > 1 + more.length && (
              <Link href="/inbox" className="inline-flex items-center gap-1 text-xs text-primary hover:underline" data-testid="whats-next-see-all">
                See all {actions.length} in your inbox <ArrowRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="whats-next-clear">
            <CheckCircle2 className="h-4 w-4 text-primary" /> You&rsquo;re all caught up. Nothing needs you right now.
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t pt-3">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarDays className="h-3.5 w-3.5" />
            {nextDate ? <>Coming up: <span className="font-medium text-foreground">{nextDate.title}</span> · {fmtDay(nextDate.date)}</> : "No dates coming up."}
          </span>
          <Link href="/calendar" className="inline-flex items-center gap-1 text-xs text-primary hover:underline shrink-0" data-testid="whats-next-calendar">
            Calendar <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

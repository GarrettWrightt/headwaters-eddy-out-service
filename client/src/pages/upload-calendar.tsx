import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { CalendarDays, CalendarClock, Upload, Flag, ArrowRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Calendar } from "@/components/ui/calendar";
import type { CalendarItem, CalendarTone, CalendarKind } from "@shared/calendar";

interface CalendarResponse {
  items: CalendarItem[];
  counts: { overdue: number; soon: number; total: number };
}

const TONE: Record<CalendarTone, { label: string; dot: string; badge: string; cell: string }> = {
  overdue: {
    label: "Overdue", dot: "bg-red-500",
    badge: "bg-red-100 text-red-800 border-red-300 dark:bg-red-950 dark:text-red-300 dark:border-red-900",
    cell: "bg-red-100 text-red-900 font-semibold dark:bg-red-950/70 dark:text-red-200",
  },
  soon: {
    label: "Due soon", dot: "bg-amber-500",
    badge: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900",
    cell: "bg-amber-100 text-amber-900 font-semibold dark:bg-amber-950/70 dark:text-amber-200",
  },
  upcoming: {
    label: "Upcoming", dot: "bg-primary",
    badge: "text-muted-foreground",
    cell: "bg-primary/15 text-foreground font-medium",
  },
  done: {
    label: "Signed off", dot: "bg-muted-foreground",
    badge: "text-muted-foreground",
    cell: "text-muted-foreground line-through",
  },
};

const KIND_ICON: Record<CalendarKind, typeof Upload> = {
  data_due: Upload,
  compliance: CalendarClock,
  period_end: Flag,
};
const KIND_LABEL: Record<CalendarKind, string> = {
  data_due: "Data request",
  compliance: "Filing",
  period_end: "Reporting period",
};
const TONE_RANK: Record<CalendarTone, number> = { overdue: 0, soon: 1, upcoming: 2, done: 3 };

/** "2026-12-20" → a Date at local midnight, so the cell shown matches the day stored. */
function parseDay(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fmtDay(iso: string): string {
  return parseDay(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** Every dated thing your inventories owe, on one calendar. */
export default function UploadCalendar() {
  const { data, isLoading } = useQuery<CalendarResponse>({ queryKey: ["/api/calendar"] });
  const [selected, setSelected] = useState<Date | undefined>();
  const items = data?.items ?? [];

  // The most urgent tone on each day drives that day's colour in the grid.
  const toneByDay = useMemo(() => {
    const map = new Map<string, CalendarTone>();
    for (const it of items) {
      const prev = map.get(it.date);
      if (prev === undefined || TONE_RANK[it.tone] < TONE_RANK[prev]) map.set(it.date, it.tone);
    }
    return map;
  }, [items]);

  const modifiers = useMemo(() => {
    const buckets: Record<CalendarTone, Date[]> = { overdue: [], soon: [], upcoming: [], done: [] };
    for (const [iso, tone] of toneByDay) buckets[tone].push(parseDay(iso));
    return buckets;
  }, [toneByDay]);

  const defaultMonth = useMemo(() => {
    const next = items.find((i) => i.tone !== "overdue" && i.tone !== "done") ?? items[0];
    return next ? parseDay(next.date) : new Date();
  }, [items]);

  const selectedKey = selected ? dayKey(selected) : null;
  const dayItems = useMemo(() => (selectedKey ? items.filter((i) => i.date === selectedKey) : []), [items, selectedKey]);

  // Grouped agenda when no single day is picked.
  const groups = useMemo(() => {
    const g: Record<"overdue" | "soon" | "later" | "done", CalendarItem[]> = { overdue: [], soon: [], later: [], done: [] };
    for (const it of items) {
      if (it.tone === "overdue") g.overdue.push(it);
      else if (it.tone === "soon") g.soon.push(it);
      else if (it.tone === "done") g.done.push(it);
      else g.later.push(it);
    }
    return g;
  }, [items]);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2" data-testid="text-calendar-title">
            <CalendarDays className="h-6 w-6 text-primary" /> Upload calendar
          </h1>
          <p className="text-muted-foreground mt-1 max-w-2xl">
            Every date your inventories are working toward in one place: when data is owed, when a filing is due, and when each reporting period closes. Headwaters emails assignees before each data date and flags filings in your inbox.
          </p>
        </div>
      </div>

      {data && (data.counts.overdue > 0 || data.counts.soon > 0) && (
        <div className="flex flex-wrap gap-3">
          {data.counts.overdue > 0 && <Badge variant="outline" className={`${TONE.overdue.badge} text-sm px-3 py-1`} data-testid="badge-overdue">{data.counts.overdue} overdue</Badge>}
          {data.counts.soon > 0 && <Badge variant="outline" className={`${TONE.soon.badge} text-sm px-3 py-1`} data-testid="badge-soon">{data.counts.soon} due soon</Badge>}
        </div>
      )}

      {isLoading && <Skeleton className="h-96" />}

      {!isLoading && items.length === 0 && (
        <Card><CardContent className="py-12 text-center space-y-2" data-testid="calendar-empty">
          <CalendarDays className="h-10 w-10 text-muted-foreground mx-auto" />
          <p className="font-medium">Nothing is scheduled yet.</p>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            Due dates land here when you set a reporting period on an inventory, send a data request with a deadline, or track a compliance filing.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Button asChild variant="outline" size="sm"><Link href="/projects">Open an inventory</Link></Button>
            <Button asChild variant="outline" size="sm"><Link href="/compliance">Track a filing</Link></Button>
          </div>
        </CardContent></Card>
      )}

      {!isLoading && items.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start">
          <Card className="lg:sticky lg:top-16">
            <CardContent className="p-3 md:p-4">
              <Calendar
                mode="single"
                selected={selected}
                onSelect={setSelected}
                defaultMonth={defaultMonth}
                showOutsideDays
                modifiers={modifiers}
                modifiersClassNames={{ overdue: TONE.overdue.cell, soon: TONE.soon.cell, upcoming: TONE.upcoming.cell, done: TONE.done.cell }}
                classNames={{ day_selected: "ring-2 ring-primary ring-inset rounded-md aria-selected:text-foreground" }}
              />
              <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 pt-2 text-xs text-muted-foreground">
                {(["overdue", "soon", "upcoming", "done"] as CalendarTone[]).map((t) => (
                  <span key={t} className="inline-flex items-center gap-1.5">
                    <span className={`h-2.5 w-2.5 rounded-full ${TONE[t].dot}`} /> {TONE[t].label}
                  </span>
                ))}
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4" data-testid="calendar-agenda">
            {selectedKey ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-semibold">{selected!.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h2>
                  <Button variant="ghost" size="sm" onClick={() => setSelected(undefined)} data-testid="button-show-all">Show everything</Button>
                </div>
                {dayItems.length === 0
                  ? <p className="text-sm text-muted-foreground">Nothing is due on this day.</p>
                  : dayItems.map((it) => <AgendaRow key={it.id} item={it} />)}
              </div>
            ) : (
              <>
                <AgendaGroup title="Overdue" items={groups.overdue} tone="overdue" />
                <AgendaGroup title="Due soon" items={groups.soon} tone="soon" />
                <AgendaGroup title="Upcoming" items={groups.later} tone="upcoming" />
                <AgendaGroup title="Signed off" items={groups.done} tone="done" />
              </>
            )}
            <p className="text-xs text-muted-foreground pt-2 border-t">
              Filing dates are suggestions you confirm with each regulator; they change. This is not legal advice.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function AgendaGroup({ title, items, tone }: { title: string; items: CalendarItem[]; tone: CalendarTone }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-2" data-testid={`agenda-group-${tone}`}>
      <div className="flex items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${TONE[tone].dot}`} />
        <h2 className="text-sm font-semibold">{title}</h2>
        <span className="text-xs text-muted-foreground">{items.length}</span>
      </div>
      {items.map((it) => <AgendaRow key={it.id} item={it} />)}
    </div>
  );
}

function AgendaRow({ item }: { item: CalendarItem }) {
  const Icon = KIND_ICON[item.kind];
  const t = TONE[item.tone];
  return (
    <Link href={item.href}>
      <Card className="hover-elevate cursor-pointer" data-testid={`calendar-item-${item.id}`}>
        <CardContent className="py-3 flex items-center gap-3">
          <Icon className={`h-5 w-5 shrink-0 ${item.tone === "overdue" ? "text-red-600 dark:text-red-400" : item.tone === "soon" ? "text-amber-600 dark:text-amber-400" : item.tone === "done" ? "text-muted-foreground" : "text-primary"}`} />
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{item.title}</span>
              <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${t.badge}`}>{KIND_LABEL[item.kind]}</Badge>
            </div>
            <p className="text-xs text-muted-foreground truncate">
              {item.clientName ? `${item.clientName} · ` : ""}{item.projectName} · {item.detail}
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-xs font-medium whitespace-nowrap">{fmtDay(item.date)}</div>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
        </CardContent>
      </Card>
    </Link>
  );
}

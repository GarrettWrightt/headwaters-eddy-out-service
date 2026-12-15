import { useState, useMemo } from "react";
import { useQuery, useQueries } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Medallion, toneForIndex } from "@/components/ui/medallion";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Link } from "wouter";
import {
  FolderKanban,
  TrendingUp,
  ArrowRight,
  ShieldCheck,
  Clock,
  Activity,
  Lock,
  Send,
  Leaf,
  BarChart3,
  Building2,
  ArrowUpRight,
  Sparkles,
  Search,
  Plus,
  Users,
  ChevronRight,
} from "lucide-react";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import type { Client, Project, EmissionEntry, ReductionTarget } from "@shared/schema";
import type { ProjectVerificationReport } from "@shared/verification";
import { Target } from "lucide-react";
import { formatEmissions, formatEmissionsShort, formatEmissionsSet } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { OnboardingChecklist, useOnboardingDismissed } from "@/components/onboarding-checklist";
import { WhatsNext } from "@/components/whats-next";
import { ContinueCard } from "@/components/continue-card";
import { featuredGuides } from "@/lib/walkthroughs";
import { FACTOR_LIBRARY_LABEL, FACTOR_COUNT_LABEL, FACTOR_SOURCES, FACTOR_SOURCES_SHORT } from "@shared/factor-library-info";

// A compact "what would you like to do?" strip of the top guides, shown on the
// business dashboard so the next useful action is always one click away.
function GuideShortcuts({ userType }: { userType: string | undefined }) {
  const guides = featuredGuides(userType);
  if (guides.length === 0) return null;
  return (
    <section className="space-y-3" data-testid="section-guide-shortcuts">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold tracking-tight">What would you like to do?</h2>
        <Link href="/guides" className="inline-flex items-center gap-1 text-sm text-primary hover:underline" data-testid="link-see-all-guides">
          See all guides <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {guides.map((g, i) => (
          <Link key={g.id} href={`/guides/${g.id}`}>
            <Card className="hover-elevate cursor-pointer h-full" data-testid={`card-shortcut-${g.id}`}>
              <CardContent className="p-4 flex flex-col gap-2 h-full">
                <Medallion icon={g.icon} tone={toneForIndex(i)} />
                <p className="text-sm font-semibold leading-snug">{g.title}</p>
                <p className="text-xs text-muted-foreground mt-auto">{g.time}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </section>
  );
}

// ─── Consultant Portfolio Dashboard ──────────────────────────────────────────

// Aggregates the automated data double-check across a set of projects.
function useDoubleCheckRate(projectIds: string[]) {
  const results = useQueries({
    queries: projectIds.map((pid) => ({
      queryKey: ["/api/projects", pid, "verification"],
      enabled: !!pid,
    })),
  });
  return useMemo(() => {
    let total = 0, verified = 0, review = 0, failed = 0;
    let settled = 0;
    for (const r of results) {
      // Treat any non-pending query (success OR error) as settled so a single
      // failed request can't pin the card in a skeleton forever; just skip its
      // (missing) data when aggregating.
      if (r.isPending) continue;
      settled++;
      const data = r.data as ProjectVerificationReport | undefined;
      if (!data) continue;
      total += data.summary.total;
      verified += data.summary.verified;
      review += data.summary.review;
      failed += data.summary.failed;
    }
    const checked = verified + review + failed;
    const passPct = checked > 0 ? Math.round((verified / checked) * 100) : 0;
    return { total, verified, review, failed, passPct, ready: settled === projectIds.length };
  }, [results, projectIds.length]);
}

function ConsultantDashboard({
  clients,
  projects,
  entries,
  isLoading,
}: {
  clients: Client[] | undefined;
  projects: Project[] | undefined;
  entries: EmissionEntry[] | undefined;
  isLoading: boolean;
}) {
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const { dismissed: onboardingDismissed } = useOnboardingDismissed();

  const onboardingStatus = {
    hasClient: (clients?.length ?? 0) > 0,
    hasProject: (projects?.length ?? 0) > 0,
    hasEntry: (entries?.length ?? 0) > 0,
  };

  // Per-project emission stats
  const projectStats = useMemo(() => {
    const map = new Map<string, {
      total: number; s1: number; s2: number; s3: number;
      count: number; scopes: Set<number>;
    }>();
    for (const e of entries || []) {
      const cur = map.get(e.projectId) ?? {
        total: 0, s1: 0, s2: 0, s3: 0, count: 0, scopes: new Set<number>(),
      };
      cur.total += e.totalCo2e || 0;
      if (e.scope === 1) cur.s1 += e.totalCo2e || 0;
      if (e.scope === 2) cur.s2 += e.totalCo2e || 0;
      if (e.scope === 3) cur.s3 += e.totalCo2e || 0;
      cur.count++;
      cur.scopes.add(e.scope);
      map.set(e.projectId, cur);
    }
    return map;
  }, [entries]);

  // Portfolio-level aggregate stats (all clients, or filtered client)
  const filteredClients = useMemo(
    () => (selectedClientId ? (clients || []).filter((c) => c.id === selectedClientId) : clients || []),
    [clients, selectedClientId],
  );

  const filteredProjects = useMemo(() => {
    const clientIds = new Set(filteredClients.map((c) => c.id));
    return (projects || []).filter((p) => clientIds.has(p.clientId));
  }, [projects, filteredClients]);

  const searchLower = search.toLowerCase();
  const visibleProjects = useMemo(
    () => filteredProjects.filter((p) => !search || p.name.toLowerCase().includes(searchLower)),
    [filteredProjects, search, searchLower],
  );

  const portfolioTotal = useMemo(
    () => filteredProjects.reduce((s, p) => s + (projectStats.get(p.id)?.total ?? 0), 0),
    [filteredProjects, projectStats],
  );

  const totalFmt = formatEmissions(portfolioTotal);

  const filteredProjectIds = useMemo(() => filteredProjects.map((p) => p.id), [filteredProjects]);
  const doubleCheck = useDoubleCheckRate(filteredProjectIds);

  // Welcome state
  if (!isLoading && !clients?.length) {
    return (
      <div className="p-4 md:p-8 space-y-6 max-w-[900px] mx-auto">
        <div className="text-center pt-4 pb-2">
          <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-5">
            <Sparkles className="h-8 w-8 text-primary" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-dashboard-title">
            Welcome to Headwaters
          </h1>
          <p className="text-muted-foreground mt-2 max-w-lg mx-auto">
            Your GHG Protocol carbon accounting platform. Follow the four steps below to complete your first inventory.
          </p>
        </div>
        <OnboardingChecklist status={onboardingStatus} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          {[
            { icon: ShieldCheck, title: "ISO 14064-1 aligned", desc: "Full GHG Protocol Corporate Standard support across Scopes 1, 2, and 3." },
            { icon: BarChart3, title: `${FACTOR_COUNT_LABEL} Emission Factors`, desc: `Pre-loaded from ${FACTOR_SOURCES_SHORT}.` },
            { icon: Activity, title: "Audit Trail Built-in", desc: "Every change is logged automatically for third-party assurance." },
          ].map((f) => (
            <Card key={f.title} className="border-border/50">
              <CardContent className="p-4">
                <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center mb-3">
                  <f.icon className="h-4 w-4 text-primary" />
                </div>
                <p className="text-sm font-semibold">{f.title}</p>
                <p className="text-xs text-muted-foreground mt-1">{f.desc}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[1300px] mx-auto">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-dashboard-title">
            Dashboard
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {selectedClientId
              ? `Showing projects for ${filteredClients[0]?.name ?? "selected client"}`
              : `${clients?.length ?? 0} client${(clients?.length ?? 0) !== 1 ? "s" : ""} · ${projects?.length ?? 0} project${(projects?.length ?? 0) !== 1 ? "s" : ""} across your portfolio`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="gap-1 px-3 py-1 text-xs font-medium" data-testid="badge-compliance">
            <ShieldCheck className="h-3 w-3" /> ISO 14064-1 aligned
          </Badge>
          <Badge variant="outline" className="gap-1 px-3 py-1 text-xs font-medium" data-testid="badge-ghg">
            <Leaf className="h-3 w-3" /> GHG Protocol
          </Badge>
        </div>
      </div>

      {/* ── Compact onboarding ─────────────────────────────────────────────── */}
      {!isLoading && onboardingStatus.hasClient && !onboardingDismissed && (
        <OnboardingChecklist status={onboardingStatus} compact />
      )}

      {/* ── Resume: jump back to the last inventory page you were on ─────────── */}
      <ContinueCard />

      {/* ── What's next: the top action and the nearest upcoming date ───────── */}
      {!isLoading && <WhatsNext />}

      {/* ── Portfolio stat cards ───────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">Clients</span>
              <Medallion icon={Users} tone="forest" size="sm" />
            </div>
            {isLoading ? <Skeleton className="h-9 w-12" /> : (
              <div className="text-3xl font-bold tracking-tight" data-testid="text-total-clients">
                {clients?.length ?? 0}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">
                {selectedClientId ? "Projects" : "Total Projects"}
              </span>
              <Medallion icon={FolderKanban} tone="slate" size="sm" />
            </div>
            {isLoading ? <Skeleton className="h-9 w-12" /> : (
              <div className="text-3xl font-bold tracking-tight" data-testid="text-total-projects">
                {filteredProjects.length}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">Portfolio Emissions</span>
              <Medallion icon={TrendingUp} tone="clay" size="sm" />
            </div>
            {isLoading ? <Skeleton className="h-9 w-24" /> : (
              <div>
                <div className="text-3xl font-bold tracking-tight" data-testid="text-total-emissions">
                  {totalFmt.value}
                </div>
                <span className="text-xs text-muted-foreground">{totalFmt.unit}</span>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">Data check</span>
              <Medallion icon={ShieldCheck} tone="olive" size="sm" />
            </div>
            {isLoading || !doubleCheck.ready ? <Skeleton className="h-9 w-16" /> : (
              <div>
                <div className="text-3xl font-bold tracking-tight" data-testid="text-verification-rate">
                  {doubleCheck.passPct}%
                </div>
                <Progress value={doubleCheck.passPct} className="h-1.5 mt-2" />
                <p className="text-xs text-muted-foreground mt-1.5" data-testid="text-double-check-detail">
                  {doubleCheck.verified} passed · {doubleCheck.review} review · {doubleCheck.failed} failed
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── Filter bar ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Client pills */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setSelectedClientId(null)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium transition-all border ${
              selectedClientId === null
                ? "bg-primary text-primary-foreground border-primary shadow-sm"
                : "bg-transparent text-muted-foreground border-border hover:bg-muted hover:text-foreground"
            }`}
            data-testid="filter-client-all"
          >
            All Clients
          </button>
          {(clients || []).map((c) => (
            <button
              key={c.id}
              onClick={() => setSelectedClientId(c.id === selectedClientId ? null : c.id)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium transition-all border truncate max-w-[180px] ${
                selectedClientId === c.id
                  ? "bg-primary text-primary-foreground border-primary shadow-sm"
                  : "bg-transparent text-muted-foreground border-border hover:bg-muted hover:text-foreground"
              }`}
              data-testid={`filter-client-${c.id}`}
            >
              {c.name}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative ml-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search projects…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 w-56 h-9"
            data-testid="input-search-projects"
          />
        </div>
      </div>

      {/* ── Project grid, grouped by client ────────────────────────────────── */}
      {isLoading ? (
        <div className="space-y-8">
          {[1, 2].map((i) => (
            <div key={i} className="space-y-3">
              <Skeleton className="h-6 w-48" />
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2].map((j) => (
                  <Card key={j}><CardContent className="p-5"><Skeleton className="h-32 w-full" /></CardContent></Card>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-10">
          {filteredClients.map((client) => {
            const clientProjects = visibleProjects.filter((p) => p.clientId === client.id);
            const allClientProjects = (projects || []).filter((p) => p.clientId === client.id);
            if (search && clientProjects.length === 0) return null;

            return (
              <div key={client.id} className="space-y-3">
                {/* Client group header */}
                <div className="flex items-center justify-between gap-4 border-b pb-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                      <Building2 className="h-4 w-4 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-base truncate" data-testid={`text-client-name-${client.id}`}>
                          {client.name}
                        </span>
                        {client.industry && (
                          <Badge variant="secondary" className="text-[11px] shrink-0">
                            {client.industry}
                          </Badge>
                        )}
                        {client.country && (
                          <span className="text-xs text-muted-foreground">{client.country}</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {allClientProjects.length} project{allClientProjects.length !== 1 ? "s" : ""}
                        {client.contactName ? ` · ${client.contactName}` : ""}
                      </p>
                    </div>
                  </div>
                  <Link href={`/clients/${client.id}`}>
                    <Button variant="outline" size="sm" className="text-xs gap-1 shrink-0" data-testid={`button-view-client-${client.id}`}>
                      View Client <ArrowUpRight className="h-3 w-3" />
                    </Button>
                  </Link>
                </div>

                {/* Project cards */}
                {clientProjects.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {clientProjects.map((project) => {
                      const stats = projectStats.get(project.id) ?? {
                        total: 0, s1: 0, s2: 0, s3: 0, count: 0, scopes: new Set<number>(),
                      };
                      const fmt = formatEmissions(stats.total);
                      const signoff = project.lockedAt
                        ? { label: "Signed off", cls: "text-green-700 dark:text-green-400", icon: Lock }
                        : project.submittedAt
                        ? { label: "Awaiting approval", cls: "text-amber-700 dark:text-amber-400", icon: Send }
                        : { label: "Draft", cls: "text-muted-foreground", icon: Clock };
                      const SignoffIcon = signoff.icon;
                      const periodStart = project.reportingPeriodStart?.slice(0, 4);
                      const periodEnd = project.reportingPeriodEnd?.slice(0, 4);
                      const period = periodStart === periodEnd ? periodStart : `${periodStart}–${periodEnd}`;

                      return (
                        <Link key={project.id} href={`/projects/${project.id}`}>
                          <Card
                            className="cursor-pointer hover-elevate group h-full"
                            data-testid={`card-project-${project.id}`}
                          >
                            <CardContent className="p-5 flex flex-col h-full gap-3">
                              {/* Top row */}
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-3 min-w-0">
                                  <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                                    <FolderKanban className="h-4 w-4 text-primary" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-semibold text-sm leading-snug group-hover:text-primary transition-colors truncate">
                                      {project.name}
                                    </p>
                                    <p className="text-xs text-muted-foreground mt-0.5">{period}</p>
                                  </div>
                                </div>
                                <Badge
                                  variant={project.status === "active" ? "default" : "secondary"}
                                  className="text-[10px] capitalize shrink-0"
                                >
                                  {project.status ?? "active"}
                                </Badge>
                              </div>

                              {/* Emissions figure */}
                              <div className="flex items-baseline gap-1">
                                {stats.total > 0 ? (
                                  <>
                                    <span className="text-2xl font-bold tabular-nums">{fmt.value}</span>
                                    <span className="text-sm text-muted-foreground">{fmt.unit}</span>
                                  </>
                                ) : (
                                  <span className="text-sm text-muted-foreground italic">No data yet</span>
                                )}
                              </div>

                              {/* Scope bar */}
                              {stats.total > 0 && (
                                <div className="space-y-1">
                                  <div className="flex gap-0.5 h-1.5 rounded-full overflow-hidden">
                                    {stats.s1 > 0 && (
                                      <div className="rounded-l-full" style={{ flex: stats.s1, background: "hsl(var(--chart-1))" }} />
                                    )}
                                    {stats.s2 > 0 && (
                                      <div style={{ flex: stats.s2, background: "hsl(var(--chart-2))" }} />
                                    )}
                                    {stats.s3 > 0 && (
                                      <div className="rounded-r-full" style={{ flex: stats.s3, background: "hsl(var(--chart-3))" }} />
                                    )}
                                  </div>
                                  <div className="flex gap-3 text-[10px] text-muted-foreground">
                                    {stats.s1 > 0 && <span>S1 {formatEmissionsShort(stats.s1)}</span>}
                                    {stats.s2 > 0 && <span>S2 {formatEmissionsShort(stats.s2)}</span>}
                                    {stats.s3 > 0 && <span>S3 {formatEmissionsShort(stats.s3)}</span>}
                                  </div>
                                </div>
                              )}

                              {/* Footer */}
                              <div className="flex items-center justify-between mt-auto pt-2 border-t text-xs text-muted-foreground">
                                <span>{stats.count} {stats.count === 1 ? "entry" : "entries"}</span>
                                <div className="flex items-center gap-1.5">
                                  <SignoffIcon className={`h-3 w-3 ${signoff.cls}`} />
                                  <span className={signoff.cls}>{signoff.label}</span>
                                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/40 group-hover:text-primary transition-colors" />
                                </div>
                              </div>
                            </CardContent>
                          </Card>
                        </Link>
                      );
                    })}

                    {/* Add project CTA card */}
                    <Link href={`/clients/${client.id}`}>
                      <Card className="cursor-pointer border-dashed hover:bg-muted/30 transition-colors h-full" data-testid={`button-add-project-${client.id}`}>
                        <CardContent className="p-5 flex flex-col items-center justify-center h-full min-h-[160px] text-muted-foreground gap-2">
                          <span
                            className="inline-flex h-11 w-11 items-center justify-center border-2 border-dashed border-primary/35 text-primary/80"
                            style={{ borderRadius: "42% 46% 43% 47% / 47% 43% 46% 42%" }}
                          >
                            <Plus className="h-5 w-5" />
                          </span>
                          <p className="text-sm font-medium text-foreground/80">New project</p>
                        </CardContent>
                      </Card>
                    </Link>
                  </div>
                ) : !search ? (
                  /* Client exists but has no projects yet */
                  <div className="rounded-xl border border-dashed p-8 flex flex-col items-center text-center text-muted-foreground gap-2.5">
                    <Medallion icon={FolderKanban} tone="forest" size="lg" />
                    <p className="text-sm font-medium text-foreground/80">Nothing here yet for {client.name}</p>
                    <Link href={`/clients/${client.id}`}>
                      <Button variant="outline" size="sm" className="mt-1 gap-1">
                        <Plus className="h-3.5 w-3.5" /> Create Project
                      </Button>
                    </Link>
                  </div>
                ) : null}
              </div>
            );
          })}

          {/* No results for search */}
          {search && visibleProjects.length === 0 && (
            <div className="rounded-xl border p-12 flex flex-col items-center text-muted-foreground gap-2">
              <Search className="h-8 w-8 opacity-30" />
              <p className="text-sm font-medium">No projects match "{search}"</p>
              <button
                onClick={() => setSearch("")}
                className="text-xs text-primary underline underline-offset-2"
              >
                Clear search
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Business (SMB) Dashboard — unchanged ────────────────────────────────────

export default function Dashboard() {
  const { user } = useAuth();
  const isBusiness = user?.userType === "business";
  const [selectedClientIdx, setSelectedClientIdx] = useState(0);
  const { dismissed: onboardingDismissed } = useOnboardingDismissed();

  const { data: clients, isLoading: loadingClients } = useQuery<Client[]>({
    queryKey: ["/api/clients"],
  });
  const { data: projects, isLoading: loadingProjects } = useQuery<Project[]>({
    queryKey: ["/api/projects"],
  });
  const { data: entries, isLoading: loadingEntries } = useQuery<EmissionEntry[]>({
    queryKey: ["/api/emission-entries"],
  });
  const { data: targets } = useQuery<ReductionTarget[]>({
    queryKey: ["/api/reduction-targets"],
  });

  const isLoading = loadingClients || loadingProjects || loadingEntries;

  const businessProjectIds = useMemo(() => {
    if (!isBusiness) return [];
    const sel = (clients || []).find((c) => c.id === user?.companyClientId) ?? (clients || [])[0];
    return (projects || []).filter((p) => p.clientId === sel?.id).map((p) => p.id);
  }, [isBusiness, clients, projects, user?.companyClientId]);
  const doubleCheck = useDoubleCheckRate(businessProjectIds);

  // ── Consultant: delegate entirely to portfolio view ──
  if (!isBusiness) {
    return (
      <ConsultantDashboard
        clients={clients}
        projects={projects}
        entries={entries}
        isLoading={isLoading}
      />
    );
  }

  // ── Business: existing single-company view ───────────────────────────────

  const clientList = clients || [];
  const clampedIdx = Math.min(selectedClientIdx, Math.max(0, clientList.length - 1));
  const selectedClient = clientList.find((c) => c.id === user?.companyClientId) ?? clientList[0];

  const clientProjects = projects?.filter((p) => p.clientId === selectedClient?.id) || [];
  const clientEntries = entries?.filter((e) =>
    clientProjects.some((p) => p.id === e.projectId)
  ) || [];

  const totalEmissions = clientEntries.reduce((sum, e) => sum + (e.totalCo2e || 0), 0);
  const scope1 = clientEntries.filter((e) => e.scope === 1).reduce((sum, e) => sum + (e.totalCo2e || 0), 0);
  const scope2 = clientEntries.filter((e) => e.scope === 2).reduce((sum, e) => sum + (e.totalCo2e || 0), 0);
  const scope3 = clientEntries.filter((e) => e.scope === 3).reduce((sum, e) => sum + (e.totalCo2e || 0), 0);

  const scopeData = [
    { name: "Scope 1", value: scope1, color: "hsl(var(--chart-1))" },
    { name: "Scope 2", value: scope2, color: "hsl(var(--chart-2))" },
    { name: "Scope 3", value: scope3, color: "hsl(var(--chart-3))" },
  ].filter((d) => d.value > 0);

  const totalEntries = clientEntries.length;
  // Sign-off is tracked per inventory (project), not per entry.
  const signoffStateOf = (p: Project) => (p.lockedAt ? "approved" : p.submittedAt ? "submitted" : "draft");
  const totalInventories = clientProjects.length;
  const signoffCounts = {
    approved: clientProjects.filter((p) => signoffStateOf(p) === "approved").length,
    submitted: clientProjects.filter((p) => signoffStateOf(p) === "submitted").length,
    draft: clientProjects.filter((p) => signoffStateOf(p) === "draft").length,
  };

  const dataQualityCounts = {
    measured: clientEntries.filter((e) => (e.dataQuality || "measured") === "measured").length,
    calculated: clientEntries.filter((e) => e.dataQuality === "calculated").length,
    estimated: clientEntries.filter((e) => e.dataQuality === "estimated").length,
    extrapolated: clientEntries.filter((e) => e.dataQuality === "extrapolated").length,
  };

  const totalFmt = formatEmissions(totalEmissions);
  // Share one unit across the three scope cards so they stay comparable.
  const [scope1Fmt, scope2Fmt, scope3Fmt] = formatEmissionsSet([scope1, scope2, scope3]);

  const onboardingStatus = {
    hasClient: (clients?.length ?? 0) > 0,
    hasProject: (projects?.length ?? 0) > 0,
    hasEntry: (entries?.length ?? 0) > 0,
  };

  const showWelcomeView = !isLoading && !onboardingStatus.hasClient;
  const showCompactChecklist = !isLoading && onboardingStatus.hasClient && !onboardingDismissed;

  if (showWelcomeView) {
    return (
      <div className="p-4 md:p-8 space-y-6 max-w-[900px] mx-auto">
        <div className="text-center pt-4 pb-2">
          <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-5">
            <Sparkles className="h-8 w-8 text-primary" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-dashboard-title">
            Welcome to Headwaters
          </h1>
          <p className="text-muted-foreground mt-2 max-w-lg mx-auto">
            Set up your company's carbon accounting in minutes. Follow the steps below to start tracking emissions.
          </p>
          <div className="mt-4">
            <Link href="/guides" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline" data-testid="link-welcome-guides">
              Not sure where to begin? Browse the step-by-step guides <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
        <OnboardingChecklist status={onboardingStatus} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          {[
            { icon: ShieldCheck, title: "ISO 14064-1 aligned", desc: "Full GHG Protocol Corporate Standard support across Scopes 1, 2, and 3." },
            { icon: BarChart3, title: `${FACTOR_COUNT_LABEL} Emission Factors`, desc: `Published factors from ${FACTOR_SOURCES_SHORT}, matched to each project's location.` },
            { icon: Activity, title: "Audit Trail Built-in", desc: "Every change is logged automatically for third-party assurance." },
          ].map((feature) => (
            <Card key={feature.title} className="border-border/50">
              <CardContent className="p-4">
                <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center mb-3">
                  <feature.icon className="h-4 w-4 text-primary" />
                </div>
                <p className="text-sm font-semibold">{feature.title}</p>
                <p className="text-xs text-muted-foreground mt-1">{feature.desc}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[1200px] mx-auto">

      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" data-testid="text-dashboard-title">
            {user?.companyName || "My Company"}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Good to see you, {user?.username}. GHG Protocol compliant carbon accounting overview.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="gap-1 px-3 py-1 text-xs font-medium" data-testid="badge-compliance">
            <ShieldCheck className="h-3 w-3" /> ISO 14064-1 aligned
          </Badge>
          <Badge variant="outline" className="gap-1 px-3 py-1 text-xs font-medium" data-testid="badge-ghg">
            <Leaf className="h-3 w-3" /> GHG Protocol
          </Badge>
        </div>
      </div>

      {showCompactChecklist && (
        <OnboardingChecklist status={onboardingStatus} compact />
      )}

      <ContinueCard />

      <WhatsNext />

      <GuideShortcuts userType={user?.userType} />

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">Active Reports</span>
              <Medallion icon={FolderKanban} tone="slate" size="sm" />
            </div>
            {isLoading ? <Skeleton className="h-9 w-12" /> : (
              <div className="text-3xl font-bold tracking-tight" data-testid="text-total-projects">
                {clientProjects.length}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">Data Entries</span>
              <Medallion icon={BarChart3} tone="forest" size="sm" />
            </div>
            {isLoading ? <Skeleton className="h-9 w-12" /> : (
              <div className="text-3xl font-bold tracking-tight" data-testid="text-total-entries">
                {totalEntries}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">Total Emissions</span>
              <Medallion icon={TrendingUp} tone="clay" size="sm" />
            </div>
            {isLoading ? <Skeleton className="h-9 w-24" /> : (
              <div>
                <div className="text-3xl font-bold tracking-tight" data-testid="text-total-emissions">
                  {totalFmt.value}
                </div>
                <span className="text-xs text-muted-foreground">{totalFmt.unit}</span>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">Data check</span>
              <Medallion icon={ShieldCheck} tone="olive" size="sm" />
            </div>
            {isLoading || !doubleCheck.ready ? <Skeleton className="h-9 w-16" /> : (
              <div>
                <div className="text-3xl font-bold tracking-tight" data-testid="text-verification-rate">
                  {doubleCheck.passPct}%
                </div>
                <Progress value={doubleCheck.passPct} className="h-1.5 mt-2" />
                <p className="text-xs text-muted-foreground mt-1.5" data-testid="text-double-check-detail">
                  {doubleCheck.verified} passed · {doubleCheck.review} review · {doubleCheck.failed} failed
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Scope Breakdown Bars */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { label: "Scope 1", sub: "Direct Emissions", fmt: scope1Fmt, color: "hsl(var(--chart-1))", val: scope1 },
          { label: "Scope 2", sub: "Energy Indirect", fmt: scope2Fmt, color: "hsl(var(--chart-2))", val: scope2 },
          { label: "Scope 3", sub: "Value Chain", fmt: scope3Fmt, color: "hsl(var(--chart-3))", val: scope3 },
        ].map((s) => {
          const pct = totalEmissions > 0 ? (s.val / totalEmissions) * 100 : 0;
          return (
            <Card key={s.label}>
              <CardContent className="p-5">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <span className="text-sm font-semibold">{s.label}</span>
                    <span className="text-xs text-muted-foreground ml-2">{s.sub}</span>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-mono">{pct.toFixed(1)}%</Badge>
                </div>
                {isLoading ? <Skeleton className="h-7 w-28" /> : (
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold" data-testid={`text-${s.label.toLowerCase().replace(" ", "")}-total`}>
                      {s.fmt.value}
                    </span>
                    <span className="text-sm text-muted-foreground">{s.fmt.unit}</span>
                  </div>
                )}
                <div className="mt-3 h-1.5 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, pct)}%`, backgroundColor: s.color }}
                  />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Charts + Verification */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pie Chart */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold">Emissions by Scope</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-52 w-full" />
            ) : scopeData.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-52 text-muted-foreground">
                <BarChart3 className="h-10 w-10 mb-3 opacity-40" />
                <p className="text-sm font-medium">No emission data yet</p>
                <p className="text-xs mt-1">Add entries to a project to see the breakdown</p>
                <Link href="/projects">
                  <Button variant="outline" size="sm" className="mt-4" data-testid="button-add-first-entry">
                    Get Started <ArrowRight className="ml-1 h-3 w-3" />
                  </Button>
                </Link>
              </div>
            ) : (
              <div>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={scopeData}
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={85}
                        paddingAngle={4}
                        dataKey="value"
                        strokeWidth={0}
                      >
                        {scopeData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: number) => [formatEmissionsShort(value), ""]}
                        contentStyle={{
                          background: "hsl(var(--popover))",
                          border: "1px solid hsl(var(--border))",
                          borderRadius: "8px",
                          fontSize: "13px",
                          padding: "8px 12px",
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex items-center justify-center gap-5 -mt-2">
                  {scopeData.map((d) => (
                    <div key={d.name} className="flex items-center gap-2 text-xs">
                      <div className="h-3 w-3 rounded-sm" style={{ background: d.color }} />
                      <span className="text-muted-foreground font-medium">
                        {d.name} — {formatEmissionsShort(d.value)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Inventory sign-off */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold">Sign-off status</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-52 w-full" />
            ) : totalInventories === 0 ? (
              <div className="flex flex-col items-center justify-center h-52 text-muted-foreground">
                <ShieldCheck className="h-10 w-10 mb-3 opacity-40" />
                <p className="text-sm font-medium">No inventories yet</p>
              </div>
            ) : (
              <div className="space-y-4 pt-1">
                <p className="text-xs text-muted-foreground -mt-1">
                  One person confirms each inventory is correct, then an admin approves and locks it. You don't sign off entries one by one.
                </p>
                {[
                  { label: "Signed off & locked", count: signoffCounts.approved, icon: Lock, color: "text-green-600", bg: "bg-green-500/10" },
                  { label: "Awaiting approval", count: signoffCounts.submitted, icon: Send, color: "text-amber-600", bg: "bg-amber-500/10" },
                  { label: "Draft", count: signoffCounts.draft, icon: Clock, color: "text-muted-foreground", bg: "bg-muted" },
                ].map((item) => (
                  <div key={item.label} className="flex items-center gap-3">
                    <div className={`h-8 w-8 rounded-lg ${item.bg} flex items-center justify-center shrink-0`}>
                      <item.icon className={`h-4 w-4 ${item.color}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-sm">{item.label}</span>
                        <span className="text-sm font-semibold tabular-nums">{item.count}</span>
                      </div>
                      <div className="h-1 bg-muted rounded-full overflow-hidden mt-1">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${totalInventories > 0 ? (item.count / totalInventories) * 100 : 0}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
                {totalEntries > 0 && (
                <div className="pt-3 mt-1 border-t">
                  <p className="text-xs font-medium text-muted-foreground mb-2">Data Quality Mix</p>
                  <div className="flex gap-0.5 h-3 rounded-full overflow-hidden">
                    {dataQualityCounts.measured > 0 && <div className="bg-chart-1" style={{ flex: dataQualityCounts.measured }} />}
                    {dataQualityCounts.calculated > 0 && <div className="bg-chart-5" style={{ flex: dataQualityCounts.calculated }} />}
                    {dataQualityCounts.estimated > 0 && <div className="bg-chart-2" style={{ flex: dataQualityCounts.estimated }} />}
                    {dataQualityCounts.extrapolated > 0 && <div className="bg-chart-3" style={{ flex: dataQualityCounts.extrapolated }} />}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
                    {[
                      { label: "Measured", count: dataQualityCounts.measured, color: "bg-chart-1" },
                      { label: "Calculated", count: dataQualityCounts.calculated, color: "bg-chart-5" },
                      { label: "Estimated", count: dataQualityCounts.estimated, color: "bg-chart-2" },
                      { label: "Extrapolated", count: dataQualityCounts.extrapolated, color: "bg-chart-3" },
                    ].filter((d) => d.count > 0).map((d) => (
                      <span key={d.label} className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                        <span className={`h-2 w-2 rounded-full ${d.color} inline-block`} />
                        {d.label} ({d.count})
                      </span>
                    ))}
                  </div>
                </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Reduction Targets */}
      {(() => {
        const clientTargets = (targets || []).filter((t) =>
          clientProjects.some((p) => p.id === t.projectId),
        );
        if (clientTargets.length === 0) return null;
        return (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Target className="h-4 w-4 text-primary" />
                Reduction Targets
              </CardTitle>
              <Link href="/reduction-targets">
                <Button variant="ghost" size="sm" className="text-xs gap-1" data-testid="button-view-all-targets">
                  View All <ArrowUpRight className="h-3 w-3" />
                </Button>
              </Link>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {clientTargets.slice(0, 4).map((t) => {
                  const project = clientProjects.find((p) => p.id === t.projectId);
                  const baseline = Number(t.baselineEmissions) || 0;
                  const targetPct = Number(t.targetReductionPct) || 0;
                  const targetEmissions = baseline * (1 - targetPct / 100);
                  const scopeFilter = t.scope ?? null;
                  const currentEmissions = (entries || [])
                    .filter((e) => e.projectId === t.projectId)
                    .filter((e) => scopeFilter == null || e.scope === scopeFilter)
                    .reduce((s, e) => s + (e.totalCo2e || 0), 0);
                  const reductionAchieved = baseline > 0 ? ((baseline - currentEmissions) / baseline) * 100 : 0;
                  const progressPct = targetPct > 0
                    ? Math.max(0, Math.min(100, (reductionAchieved / targetPct) * 100))
                    : 0;
                  const onTrack = reductionAchieved >= 0;
                  const baseFmt = formatEmissions(baseline);
                  const targetFmt = formatEmissions(targetEmissions);
                  const currFmt = formatEmissions(currentEmissions);
                  return (
                    <div
                      key={t.id}
                      className="p-4 rounded-lg border bg-card"
                      data-testid={`card-target-${t.id}`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">
                            {targetPct}% reduction by {t.targetYear}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {project?.name ?? "Project"} · baseline {t.baselineYear}
                            {scopeFilter ? ` · Scope ${scopeFilter}` : " · All scopes"}
                          </p>
                        </div>
                        <Badge
                          variant={onTrack ? "default" : "destructive"}
                          className="text-[10px] shrink-0"
                        >
                          {onTrack ? "On track" : "Off track"}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-xs mb-2">
                        <div>
                          <p className="text-muted-foreground">Baseline</p>
                          <p className="font-mono font-semibold">{baseFmt.value} {baseFmt.unit}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Current</p>
                          <p className="font-mono font-semibold">{currFmt.value} {currFmt.unit}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Target</p>
                          <p className="font-mono font-semibold">{targetFmt.value} {targetFmt.unit}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Progress value={progressPct} className="h-1.5 flex-1" />
                        <span className="text-[11px] font-mono tabular-nums text-muted-foreground shrink-0">
                          {reductionAchieved >= 0 ? "−" : "+"}
                          {Math.abs(reductionAchieved).toFixed(1)}% / {targetPct}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {/* Projects / Reports */}
      {clientProjects.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base font-semibold">My Reports</CardTitle>
            <Link href={selectedClient ? `/clients/${selectedClient.id}` : "/projects"}>
              <Button variant="ghost" size="sm" className="text-xs gap-1" data-testid="button-view-client-projects">
                View All <ArrowUpRight className="h-3 w-3" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {clientProjects.map((project) => {
                const pEntries = entries?.filter((e) => e.projectId === project.id) || [];
                const pTotal = pEntries.reduce((s, e) => s + (e.totalCo2e || 0), 0);
                const pSignoff = project.lockedAt
                  ? { label: "Signed off", cls: "text-green-700 dark:text-green-400", icon: Lock }
                  : project.submittedAt
                  ? { label: "Awaiting approval", cls: "text-amber-700 dark:text-amber-400", icon: Send }
                  : { label: "Draft", cls: "text-muted-foreground", icon: Clock };
                const PSignoffIcon = pSignoff.icon;
                const coveredScopes = new Set(pEntries.map((e) => e.scope));
                const pFmt = formatEmissions(pTotal);

                return (
                  <Link key={project.id} href={`/projects/${project.id}`}>
                    <div
                      className="flex items-center gap-4 p-3 rounded-lg border hover:bg-muted/40 transition-colors cursor-pointer group"
                      data-testid={`row-project-${project.id}`}
                    >
                      <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                        <FolderKanban className="h-4 w-4 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-sm truncate group-hover:text-primary transition-colors">
                            {project.name}
                          </span>
                          <Badge
                            variant={project.status === "active" ? "default" : "secondary"}
                            className="text-[10px] capitalize shrink-0"
                          >
                            {project.status}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-3 mt-0.5">
                          <span className="text-xs text-muted-foreground">
                            {project.reportingPeriodStart?.slice(0, 4)}
                            {project.reportingPeriodStart?.slice(0, 4) !== project.reportingPeriodEnd?.slice(0, 4)
                              ? `–${project.reportingPeriodEnd?.slice(0, 4)}`
                              : ""} · {pEntries.length} entries
                          </span>
                          <div className="flex gap-1">
                            {[1, 2, 3].map((s) => (
                              <span
                                key={s}
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                  coveredScopes.has(s)
                                    ? "bg-primary/15 text-primary"
                                    : "bg-muted text-muted-foreground/30"
                                }`}
                              >
                                S{s}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-semibold">
                          {pTotal > 0 ? `${pFmt.value} ${pFmt.unit}` : "—"}
                        </div>
                        <div className="flex items-center gap-1 mt-1 justify-end">
                          <PSignoffIcon className={`h-3 w-3 ${pSignoff.cls}`} />
                          <span className={`text-[10px] ${pSignoff.cls}`}>{pSignoff.label}</span>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted-foreground/40 shrink-0 group-hover:text-primary transition-colors" />
                    </div>
                  </Link>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Empty state */}
      {!isLoading && clientProjects.length === 0 && selectedClient && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <FolderKanban className="h-10 w-10 mb-3 opacity-40" />
            <p className="text-sm font-medium">
              No projects yet, {user?.companyName || user?.username}
            </p>
            <p className="text-xs mt-1">
              Create your first project to start tracking your emissions.
            </p>
            <Link href="/projects">
              <Button variant="outline" size="sm" className="mt-4" data-testid="button-create-first-project">
                Create Project <ArrowRight className="ml-1 h-3 w-3" />
              </Button>
            </Link>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

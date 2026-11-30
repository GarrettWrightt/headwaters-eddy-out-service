import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ClipboardList, Search, Clock, FileEdit, Plus, Trash2, Download, ArrowRight } from "lucide-react";
import { Link } from "wouter";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import type { AuditLog, Project, Client } from "@shared/schema";

export default function AuditTrail() {
  const [search, setSearch] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const { toast } = useToast();

  const { data: currentUser } = useQuery<{ role: string }>({
    queryKey: ["/api/auth/me"],
  });

  const canExport = currentUser?.role === "admin" || currentUser?.role === "editor";

  const downloadCsv = async () => {
    try {
      const url = selectedProjectId === "all"
        ? "/api/audit-logs/export"
        : `/api/projects/${selectedProjectId}/audit-report`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      const project = projects?.find((p) => p.id === selectedProjectId);
      a.download = selectedProjectId === "all"
        ? "full_audit_trail.csv"
        : `${project?.name || "project"}_audit_trail.csv`;
      a.click();
      URL.revokeObjectURL(objectUrl);
      toast({ title: "Audit trail downloaded" });
    } catch {
      toast({ title: "Download failed", variant: "destructive" });
    }
  };

  const { data: logs, isLoading } = useQuery<AuditLog[]>({
    queryKey: ["/api/audit-logs"],
  });

  const { data: projects } = useQuery<Project[]>({
    queryKey: ["/api/projects"],
  });

  const { data: clients } = useQuery<Client[]>({
    queryKey: ["/api/clients"],
  });

  const projectFiltered = selectedProjectId === "all"
    ? logs
    : logs?.filter((l) => l.projectId === selectedProjectId);

  const filtered = projectFiltered?.filter((l) =>
    l.action.toLowerCase().includes(search.toLowerCase()) ||
    l.entityType.toLowerCase().includes(search.toLowerCase()) ||
    l.notes?.toLowerCase().includes(search.toLowerCase())
  );

  const getProjectName = (projectId: string | null) => {
    if (!projectId) return null;
    const project = projects?.find((p) => p.id === projectId);
    if (!project) return null;
    const client = clients?.find((c) => c.id === project.clientId);
    return `${project.name}${client ? ` (${client.name})` : ""}`;
  };

  const actionIcon = (action: string) => {
    if (action.includes("create") || action.includes("add")) return <Plus className="h-3.5 w-3.5 text-primary" />;
    if (action.includes("update") || action.includes("edit")) return <FileEdit className="h-3.5 w-3.5 text-chart-4" />;
    if (action.includes("delete")) return <Trash2 className="h-3.5 w-3.5 text-destructive" />;
    return <Clock className="h-3.5 w-3.5 text-muted-foreground" />;
  };

  const grouped = (() => {
    if (selectedProjectId !== "all" || !filtered) return null;
    const map = new Map<string, AuditLog[]>();
    filtered.forEach((log) => {
      const key = log.projectId || "__none__";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(log);
    });
    return map;
  })();

  const renderLogCard = (log: AuditLog) => (
    <Card key={log.id} data-testid={`card-audit-${log.id}`}>
      <CardContent className="flex items-start gap-3 p-4">
        <div className="mt-0.5">{actionIcon(log.action)}</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-medium">{log.action}</p>
            <Badge variant="secondary" className="text-xs">{log.entityType}</Badge>
          </div>
          {log.notes && (
            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{log.notes}</p>
          )}
          <p className="text-xs text-muted-foreground mt-1">
            {log.timestamp ? new Date(log.timestamp).toLocaleString() : ""}
          </p>
        </div>
      </CardContent>
    </Card>
  );

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[1400px] mx-auto">
      <div>
        <h1 className="text-3xl font-bold tracking-tight" data-testid="text-audit-title">Audit Trail</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Complete record of all changes for compliance and legal review
        </p>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <Select value={selectedProjectId} onValueChange={setSelectedProjectId}>
          <SelectTrigger className="w-64" data-testid="select-audit-project">
            <SelectValue placeholder="All Projects" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Projects</SelectItem>
            {projects?.map((p) => {
              const client = clients?.find((c) => c.id === p.clientId);
              return (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} ({client?.name})
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>

        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search audit logs..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            data-testid="input-search-audit"
          />
        </div>

        {filtered && (
          <p className="text-xs text-muted-foreground" data-testid="text-audit-count">
            {filtered.length} log{filtered.length !== 1 ? "s" : ""}
          </p>
        )}

        {canExport && (
          <Button variant="outline" onClick={downloadCsv} data-testid="button-download-audit-csv" className="ml-auto">
            <Download className="h-4 w-4 mr-1" />
            Export CSV
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      ) : !filtered?.length ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <div className="h-14 w-14 rounded-xl bg-muted flex items-center justify-center mb-4">
              <ClipboardList className="h-7 w-7 text-muted-foreground opacity-40" />
            </div>
            <h3 className="text-lg font-medium mb-1">
              {selectedProjectId !== "all" ? "No changes recorded yet" : "No audit logs yet"}
            </h3>
            <p className="text-sm text-muted-foreground text-center max-w-xs mb-4">
              {selectedProjectId !== "all"
                ? "Changes to emission entries in this project will appear here automatically."
                : "All actions — creating clients, adding emission entries, updating data — are logged here for compliance."}
            </p>
            {selectedProjectId === "all" && !logs?.length && (
              <Link href="/clients">
                <Button variant="outline" data-testid="button-audit-empty-start">
                  Start by adding a client <ArrowRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              </Link>
            )}
          </CardContent>
        </Card>
      ) : selectedProjectId !== "all" ? (
        <div className="space-y-2">
          {filtered.map(renderLogCard)}
        </div>
      ) : grouped ? (
        <div className="space-y-6">
          {Array.from(grouped.entries()).map(([projectId, projectLogs]) => (
            <div key={projectId} className="space-y-2">
              <h3 className="text-sm font-medium text-muted-foreground border-b pb-2" data-testid={`text-audit-group-${projectId}`}>
                {projectId === "__none__" ? "General / No Project" : getProjectName(projectId) || "Unknown Project"}
                <span className="ml-2 text-xs">({projectLogs.length})</span>
              </h3>
              {projectLogs.map(renderLogCard)}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  FileArchive,
  Download,
  Search,
  Database,
  ShieldCheck,
  FileText,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { EmissionEntry } from "@shared/schema";

const PAGE_SIZE = 25;

const SCOPE_LABELS: Record<number, string> = { 1: "Scope 1", 2: "Scope 2", 3: "Scope 3" };

export default function Appendix() {
  const { toast } = useToast();
  const [revealed, setRevealed] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [downloading, setDownloading] = useState<string | null>(null);

  const { data: entries, isLoading } = useQuery<EmissionEntry[]>({
    queryKey: ["/api/emission-entries"],
    enabled: revealed,
  });

  const filtered = (entries || []).filter((e) => {
    if (!search) return true;
    const s = search.toLowerCase();
    return (
      e.description?.toLowerCase().includes(s) ||
      e.scopeCategory?.toLowerCase().includes(s) ||
      e.activityUnit?.toLowerCase().includes(s)
    );
  });

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const download = async (url: string, filename: string, key: string) => {
    setDownloading(key);
    try {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(link.href);
      toast({ title: "Download started", description: filename });
    } catch (err: any) {
      toast({ title: "Download failed", description: err.message, variant: "destructive" });
    } finally {
      setDownloading(null);
    }
  };

  const totalKg = (entries || []).reduce((sum, e) => sum + (e.totalCo2e || 0), 0);

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-[1400px] mx-auto">
      <div>
        <h1 className="text-3xl font-bold tracking-tight" data-testid="text-appendix-title">
          Raw Data Appendix
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          A complete, audit-ready record of every emission entry and change. Generate it on demand
          for verifiers, auditors, or your own files.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <Card className="hover-elevate">
          <CardContent className="flex items-start justify-between gap-3 p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-primary">
                <FileText className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-semibold text-sm">Full data export (CSV)</h3>
                <p className="text-xs text-muted-foreground">
                  Every emission entry with activity data, factors, and calculated CO2e in GHG
                  Protocol audit format.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              disabled={downloading === "data"}
              onClick={() => download("/api/export-all", "headwaters-raw-data.csv", "data")}
              data-testid="button-download-data"
            >
              <Download className="h-4 w-4 mr-1" /> CSV
            </Button>
          </CardContent>
        </Card>

        <Card className="hover-elevate">
          <CardContent className="flex items-start justify-between gap-3 p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-primary">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-semibold text-sm">Full audit trail (CSV)</h3>
                <p className="text-xs text-muted-foreground">
                  Every create, update, and delete with user, timestamp, and before/after values.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              disabled={downloading === "audit"}
              onClick={() => download("/api/audit-logs/export", "headwaters-audit-trail.csv", "audit")}
              data-testid="button-download-audit"
            >
              <Download className="h-4 w-4 mr-1" /> CSV
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Database className="h-4 w-4" /> Raw entries appendix
            </CardTitle>
            {revealed && entries && (
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs" data-testid="badge-entry-count">
                  {entries.length} entries
                </Badge>
                <Badge variant="outline" className="text-xs" data-testid="badge-total-kg">
                  {Math.round(totalKg).toLocaleString()} kgCO2e
                </Badge>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {!revealed ? (
            <div className="flex flex-col items-center justify-center text-center py-12 gap-3">
              <FileArchive className="h-10 w-10 text-muted-foreground" />
              <p className="text-sm text-muted-foreground max-w-md">
                The appendix is generated on demand to keep things fast. Click below to load the full
                raw data table.
              </p>
              <Button onClick={() => setRevealed(true)} data-testid="button-generate-appendix">
                <FileArchive className="h-4 w-4 mr-2" /> Generate appendix
              </Button>
            </div>
          ) : isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <>
              <div className="relative mb-3">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search entries…"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="pl-9"
                  data-testid="input-search-appendix"
                />
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Scope</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Activity</TableHead>
                      <TableHead className="hidden sm:table-cell">Unit</TableHead>
                      <TableHead className="text-right">kgCO2e</TableHead>
                      <TableHead className="hidden md:table-cell">Quality</TableHead>
                      <TableHead className="hidden md:table-cell">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paged.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                          No entries found
                        </TableCell>
                      </TableRow>
                    ) : (
                      paged.map((e) => (
                        <TableRow key={e.id} data-testid={`row-appendix-${e.id}`}>
                          <TableCell>
                            <Badge variant="secondary" className="text-xs">
                              {SCOPE_LABELS[e.scope] || e.scope}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm">{e.scopeCategory}</TableCell>
                          <TableCell className="text-sm font-medium max-w-[220px] truncate">
                            {e.description}
                          </TableCell>
                          <TableCell className="text-right text-sm font-mono">
                            {e.activityData?.toLocaleString()}
                          </TableCell>
                          <TableCell className="hidden sm:table-cell text-sm text-muted-foreground">
                            {e.activityUnit}
                          </TableCell>
                          <TableCell className="text-right text-sm font-mono">
                            {(e.totalCo2e || 0).toFixed(2)}
                          </TableCell>
                          <TableCell className="hidden md:table-cell text-sm text-muted-foreground capitalize">
                            {e.dataQuality}
                          </TableCell>
                          <TableCell className="hidden md:table-cell">
                            <Badge variant="outline" className="text-xs capitalize">
                              {e.verificationStatus}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 mt-3">
                  <p className="text-sm text-muted-foreground">
                    Showing {(page - 1) * PAGE_SIZE + 1}-
                    {Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}
                  </p>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page === 1}
                      data-testid="button-appendix-prev"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <span className="text-sm px-3">
                      Page {page} of {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page === totalPages}
                      data-testid="button-appendix-next"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

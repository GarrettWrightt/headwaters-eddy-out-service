import { useState } from "react";
import * as XLSX from "xlsx";
import { useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Upload, Loader2, CheckCircle2, AlertTriangle, Gauge, Fuel, Clock } from "lucide-react";
import { classifySensorReading, type TelemetryFeedRow } from "@shared/telemetry-import";

interface RawRow {
  [key: string]: string;
}

function parseCSVText(text: string): { headers: string[]; rows: RawRow[] } {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim() !== "");
  if (lines.length === 0) return { headers: [], rows: [] };
  const splitLine = (line: string) => {
    const cells: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  };
  const headers = splitLine(lines[0]);
  const rows = lines.slice(1).map((line) => {
    const cells = splitLine(line);
    const row: RawRow = {};
    headers.forEach((h, i) => { row[h] = cells[i] ?? ""; });
    return row;
  });
  return { headers, rows };
}

function aoaToRows(aoa: any[][]): { headers: string[]; rows: RawRow[] } {
  const nonEmpty = (aoa || []).filter((r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim() !== ""));
  if (nonEmpty.length === 0) return { headers: [], rows: [] };
  const headers = nonEmpty[0].map((h) => String(h ?? "").trim());
  const rows = nonEmpty.slice(1).map((r) => {
    const row: RawRow = {};
    headers.forEach((h, i) => { row[h] = String(r[i] ?? "").trim(); });
    return row;
  });
  return { headers, rows };
}

const REQUIRED_COLUMNS = ["company_name", "location_name", "device_id", "device_name", "timestamp", "sensor_id", "name", "type", "unit", "value"];

interface PreviewGroup {
  companyName: string;
  locationName: string;
  fuelSensors: number;
  utilizationSensors: number;
  ignoredRows: number;
}

interface ImportSummary {
  clientsCreated: number;
  projectsCreated: number;
  entriesCreated: number;
  totalFuelLitres: number;
  utilizationUpdates: { device: string; sensor: string; deltaHours: number }[];
  baselinesEstablished: number;
  warnings: string[];
}

export default function TelemetryImportTab() {
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<TelemetryFeedRow[]>([]);
  const [preview, setPreview] = useState<PreviewGroup[]>([]);
  const [missingColumns, setMissingColumns] = useState<string[]>([]);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const { toast } = useToast();

  const buildPreview = (feedRows: TelemetryFeedRow[]): PreviewGroup[] => {
    const groups = new Map<string, PreviewGroup>();
    for (const row of feedRows) {
      const key = `${row.company_name}\u0000${row.location_name}`;
      let g = groups.get(key);
      if (!g) {
        g = { companyName: row.company_name, locationName: row.location_name, fuelSensors: 0, utilizationSensors: 0, ignoredRows: 0 };
        groups.set(key, g);
      }
      const purpose = classifySensorReading(row);
      if (purpose === "fuel") g.fuelSensors++;
      else if (purpose === "utilization") g.utilizationSensors++;
      else g.ignoredRows++;
    }
    return Array.from(groups.values());
  };

  const loadFile = (file: File) => {
    setFileName(file.name);
    setSummary(null);
    const isExcel = /\.(xlsx|xls)$/i.test(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      let headers: string[] = [];
      let parsedRows: RawRow[] = [];
      try {
        if (isExcel) {
          const data = new Uint8Array(ev.target?.result as ArrayBuffer);
          const wb = XLSX.read(data, { type: "array" });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: "", raw: false });
          ({ headers, rows: parsedRows } = aoaToRows(aoa));
        } else {
          ({ headers, rows: parsedRows } = parseCSVText(ev.target?.result as string));
        }
      } catch {
        toast({ title: "Couldn't read file", description: "The file could not be parsed. Please check the format.", variant: "destructive" });
        return;
      }
      const missing = REQUIRED_COLUMNS.filter((c) => !headers.includes(c));
      setMissingColumns(missing);
      if (missing.length > 0) {
        setRows([]);
        setPreview([]);
        return;
      }
      const feedRows = parsedRows.map((r) => ({
        ...r,
        value: Number(r.value),
        timestamp: Number(r.timestamp),
      })) as unknown as TelemetryFeedRow[];
      setRows(feedRows);
      setPreview(buildPreview(feedRows));
    };
    if (isExcel) reader.readAsArrayBuffer(file);
    else reader.readAsText(file);
  };

  const importMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/telemetry-import", { rows });
      return (await res.json()) as ImportSummary;
    },
    onSuccess: (data) => {
      setSummary(data);
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      queryClient.invalidateQueries({ queryKey: ["/api/emission-entries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/audit-logs"] });
      toast({ title: "Telemetry import complete", description: `${data.entriesCreated} emission entries created` });
    },
    onError: (err: any) => {
      toast({ title: "Import failed", description: err?.message || "Something went wrong", variant: "destructive" });
    },
  });

  const totalFuelSensors = preview.reduce((s, g) => s + g.fuelSensors, 0);
  const totalUtilSensors = preview.reduce((s, g) => s + g.utilizationSensors, 0);
  const totalIgnored = preview.reduce((s, g) => s + g.ignoredRows, 0);

  return (
    <div className="space-y-6" data-testid="panel-telemetry-import">
      <Card className="shadow-soft">
        <CardHeader>
          <CardTitle>Import a telemetry feed</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Upload a long-format IoT sensor export (e.g. a pulseCHECKER feed). We'll automatically
            match or create a client and project from the company/location in the file, track cumulative
            fuel and engine-hours meters over time, and log fuel used since your last import as emission
            entries — filtering out unrelated sensor noise like flow rate or temperature.
          </p>
          <label
            htmlFor="telemetry-file-input"
            className="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 cursor-pointer hover-elevate"
            data-testid="dropzone-telemetry"
          >
            <Upload className="h-8 w-8 text-muted-foreground" />
            <span className="text-sm font-medium">{fileName || "Click to choose a CSV or Excel file"}</span>
            <span className="text-xs text-muted-foreground">.csv, .xlsx, .xls</span>
            <input
              id="telemetry-file-input"
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              data-testid="input-telemetry-file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) loadFile(file);
              }}
            />
          </label>

          {missingColumns.length > 0 && (
            <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm" data-testid="text-missing-columns">
              <AlertTriangle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
              <span>
                This file is missing required columns: <strong>{missingColumns.join(", ")}</strong>. It doesn't look
                like a supported telemetry feed export.
              </span>
            </div>
          )}

          {preview.length > 0 && !summary && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3">
                <Badge variant="outline" className="gap-1.5 py-1" data-testid="badge-fuel-count">
                  <Fuel className="h-3.5 w-3.5" /> {totalFuelSensors} fuel meter reading(s)
                </Badge>
                <Badge variant="outline" className="gap-1.5 py-1" data-testid="badge-util-count">
                  <Clock className="h-3.5 w-3.5" /> {totalUtilSensors} engine-hours reading(s)
                </Badge>
                <Badge variant="outline" className="gap-1.5 py-1 text-muted-foreground" data-testid="badge-ignored-count">
                  <Gauge className="h-3.5 w-3.5" /> {totalIgnored} other reading(s) ignored
                </Badge>
              </div>

              <div className="rounded-md border divide-y">
                {preview.map((g, i) => (
                  <div key={i} className="p-3 text-sm flex flex-wrap items-center justify-between gap-2" data-testid={`row-telemetry-group-${i}`}>
                    <div>
                      <div className="font-medium">{g.companyName}</div>
                      <div className="text-xs text-muted-foreground">{g.locationName}</div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {g.fuelSensors} fuel · {g.utilizationSensors} hours · {g.ignoredRows} ignored
                    </div>
                  </div>
                ))}
              </div>

              <p className="text-xs text-muted-foreground">
                Fuel and engine-hours meters report a running lifetime total. On the first import for a meter we
                just record a baseline; from then on, each import calculates the usage since the last import.
              </p>

              <Button
                onClick={() => importMutation.mutate()}
                disabled={importMutation.isPending}
                data-testid="button-import-telemetry"
              >
                {importMutation.isPending ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Importing...</>
                ) : (
                  "Import telemetry feed"
                )}
              </Button>
            </div>
          )}

          {summary && (
            <div className="space-y-3 rounded-md border p-4" data-testid="panel-telemetry-summary">
              <div className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle2 className="h-4 w-4 text-green-600" /> Import complete
              </div>
              <ul className="text-sm space-y-1 text-muted-foreground">
                <li data-testid="text-summary-clients">{summary.clientsCreated} client(s) created</li>
                <li data-testid="text-summary-projects">{summary.projectsCreated} project(s) created</li>
                <li data-testid="text-summary-entries">{summary.entriesCreated} emission entries created ({summary.totalFuelLitres.toFixed(1)} litres of fuel)</li>
                <li data-testid="text-summary-baselines">{summary.baselinesEstablished} meter(s) seen for the first time (baseline only, no entry)</li>
              </ul>
              {summary.utilizationUpdates.length > 0 && (
                <div className="text-sm">
                  <div className="font-medium mb-1">Engine-hours tracked (no emissions — utilization only):</div>
                  <ul className="text-xs text-muted-foreground space-y-0.5">
                    {summary.utilizationUpdates.map((u, i) => (
                      <li key={i} data-testid={`text-utilization-${i}`}>{u.device} — {u.sensor}: +{u.deltaHours.toFixed(1)} hrs</li>
                    ))}
                  </ul>
                </div>
              )}
              {summary.warnings.length > 0 && (
                <div className="text-sm">
                  <div className="font-medium mb-1 flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5" /> Notes</div>
                  <ul className="text-xs text-muted-foreground space-y-0.5">
                    {summary.warnings.map((w, i) => <li key={i} data-testid={`text-warning-${i}`}>{w}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

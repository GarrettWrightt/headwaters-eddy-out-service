import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Download, FileCheck2, FileText, XCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

interface Check { id: string; label: string; severity: "blocker" | "important" | "advisory"; passed: boolean; detail: string }
interface Readiness { score: number; grade: string; checks: Check[]; signedOff: boolean; totalTco2e: number }

const GRADE: Record<string, string> = {
  "Assurance-ready": "bg-primary/15 text-primary border-primary/30",
  "Nearly ready": "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900",
  "Gaps to close": "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900",
  "Not ready": "bg-red-100 text-red-800 border-red-300 dark:bg-red-950 dark:text-red-300 dark:border-red-900",
};

/** Assurance readiness: what an auditor needs, and the pack to hand them. */
export function AssuranceCard({ projectId }: { projectId: string }) {
  const { data } = useQuery<Readiness>({ queryKey: [`/api/projects/${projectId}/assurance`] });
  if (!data || data.totalTco2e === 0) return null;
  const gaps = data.checks.filter((c) => !c.passed);
  return (
    <Card data-testid="card-assurance">
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex flex-wrap items-center gap-2">
          <FileCheck2 className="h-4 w-4 text-primary" /> Assurance readiness
          <Badge variant="outline" className={GRADE[data.grade] ?? ""}>{data.score}/100 · {data.grade}</Badge>
        </CardTitle>
        <CardDescription>Limited assurance means an auditor can trace every number to a record. This is how ready you are, and the pack to hand them.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Progress value={data.score} />
        <div className="space-y-1.5">
          {data.checks.map((c) => (
            <div key={c.id} className="flex items-start gap-2 text-sm">
              {c.passed ? <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-primary" /> : <XCircle className={`h-4 w-4 mt-0.5 shrink-0 ${c.severity === "blocker" ? "text-red-600 dark:text-red-400" : c.severity === "important" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`} />}
              <div>
                <span className={c.passed ? "text-muted-foreground" : "font-medium"}>{c.label}</span>
                {!c.passed && <p className="text-xs text-muted-foreground">{c.detail}</p>}
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button asChild size="sm" className="gap-1" data-testid="button-assurance-pdf"><a href={`/api/projects/${projectId}/assurance-pack.pdf`} download><FileText className="h-4 w-4" /> Assurance pack (PDF)</a></Button>
          <Button asChild size="sm" variant="outline" className="gap-1"><a href={`/api/projects/${projectId}/assurance-pack.csv`} download><Download className="h-4 w-4" /> Evidence index (CSV)</a></Button>
        </div>
      </CardContent>
    </Card>
  );
}

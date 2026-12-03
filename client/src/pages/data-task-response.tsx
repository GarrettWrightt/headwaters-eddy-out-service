import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { CheckCircle2, ClipboardList, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface PublicTask {
  title: string; details: string | null; assigneeName: string | null; dueDate: string | null; status: string;
  response: { note?: string; value?: number | null; unit?: string; link?: string; name?: string } | null;
  requester: string; projectName: string | null;
}

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

/** Public page where an assignee answers a data request. No account needed. */
export default function DataTaskResponse() {
  const { token } = useParams<{ token: string }>();
  const url = `/api/public/data-tasks/${token}`;
  const { data, error, isLoading } = useQuery<PublicTask>({ queryKey: [url], queryFn: () => call("GET", url), retry: false });
  const [f, setF] = useState({ note: "", value: "", unit: "", link: "", name: "" });
  const [sent, setSent] = useState(false);
  const submit = useMutation({ mutationFn: () => call("POST", url, f), onSuccess: () => setSent(true) });

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <header className="border-b"><div className="max-w-xl mx-auto px-4 py-3 flex items-center gap-2 text-sm text-muted-foreground"><ClipboardList className="h-4 w-4 text-primary" /> Data request{data ? ` from ${data.requester}` : ""}</div></header>
      <main className="max-w-xl mx-auto px-4 py-8 space-y-6">{children}</main>
    </div>
  );
  if (isLoading) return shell(<Loader2 className="h-6 w-6 animate-spin mx-auto" />);
  if (error || !data) return shell(<Card><CardContent className="py-8 text-center text-muted-foreground">{(error as Error)?.message ?? "This link is not valid."}</CardContent></Card>);
  if (sent || data.status === "done") {
    return shell(<Card><CardContent className="py-10 text-center space-y-3">
      <CheckCircle2 className="h-10 w-10 text-primary mx-auto" />
      <p className="text-lg font-medium">{data.status === "done" ? "This request is complete." : `Thank you. ${data.requester} has your answer.`}</p>
      <p className="text-sm text-muted-foreground">{data.status === "done" ? `Contact ${data.requester} if something needs to change.` : "Reminders for this request stop now."}</p>
    </CardContent></Card>);
  }

  const due = data.dueDate ? new Date(data.dueDate).toLocaleDateString(undefined, { dateStyle: "long", timeZone: "UTC" }) : null;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return shell(
    <>
      <div>
        <p className="text-sm text-muted-foreground">{data.assigneeName ? `For ${data.assigneeName}` : ""}{data.projectName ? ` · ${data.projectName}` : ""}</p>
        <h1 className="text-2xl font-semibold mt-1">{data.title}</h1>
        {data.details && <p className="mt-2 whitespace-pre-wrap">{data.details}</p>}
        {due && <p className="mt-2 text-sm text-muted-foreground">Needed by {due}</p>}
        {data.status === "submitted" && <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">You already answered. Sending again replaces your earlier answer.</p>}
      </div>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit.mutate(); }}>
        <div className="space-y-1"><Label htmlFor="note">Your answer *</Label><Textarea id="note" rows={4} required value={f.note} onChange={set("note")} placeholder="The figure, what period it covers, and where it came from" data-testid="input-task-note" /></div>
        <div className="grid gap-3 grid-cols-[1fr_8rem]">
          <div className="space-y-1"><Label htmlFor="value">Amount</Label><Input id="value" inputMode="decimal" value={f.value} onChange={set("value")} placeholder="Optional" /></div>
          <div className="space-y-1"><Label htmlFor="unit">Unit</Label><Input id="unit" value={f.unit} onChange={set("unit")} placeholder="kWh, therms…" /></div>
        </div>
        <div className="space-y-1"><Label htmlFor="link">Link to the document</Label><Input id="link" type="url" value={f.link} onChange={set("link")} placeholder="https://… (shared drive, Dropbox, utility portal)" /></div>
        <div className="space-y-1"><Label htmlFor="name">Your name</Label><Input id="name" value={f.name} onChange={set("name")} /></div>
        {submit.error && <p className="text-sm text-destructive">{(submit.error as Error).message}</p>}
        <Button type="submit" size="lg" disabled={submit.isPending} data-testid="button-submit-task">{submit.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Send to {data.requester}</Button>
      </form>
    </>,
  );
}

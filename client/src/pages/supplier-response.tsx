import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { CheckCircle2, Droplets, Loader2, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface PublicRequest {
  supplierName: string;
  requester: string;
  message: string | null;
  dueDate: string | null;
  status: string;
  locked: boolean;
  response: Record<string, unknown> | null;
}

type Form = Record<string, string | boolean>;

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

function Num({ id, label, hint, form, set }: { id: string; label: string; hint?: string; form: Form; set: (k: string, v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" min="0" step="any" inputMode="decimal" value={String(form[id] ?? "")} onChange={(e) => set(id, e.target.value)} data-testid={`input-${id}`} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Public page a supplier opens from a data request link. No account needed. */
export default function SupplierResponse() {
  const { token } = useParams<{ token: string }>();
  const url = `/api/public/supplier-requests/${token}`;
  const { data, error, isLoading } = useQuery<PublicRequest>({ queryKey: [url], queryFn: () => call("GET", url), retry: false });
  const [mode, setMode] = useState<"totals" | "allocated">("totals");
  const [form, setForm] = useState<Form>({ reportingYear: String(new Date().getFullYear() - 1), revenueCurrency: "USD", methodology: "ghg_protocol" });
  const set = (k: string, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  const [submitted, setSubmitted] = useState(false);

  const submit = useMutation({
    mutationFn: () => {
      const keep = mode === "allocated" ? ["allocatedTco2e"] : ["scope1Tco2e", "scope2LocationTco2e", "scope2MarketTco2e", "scope3Tco2e", "revenue", "revenueCurrency"];
      const shared = ["companyName", "contactName", "reportingYear", "methodology", "thirdPartyVerified", "verifier", "hasReductionTarget", "notes", "shareWithNetwork", "companyDomain"];
      const body = Object.fromEntries(Object.entries(form).filter(([k, v]) => (keep.includes(k) || shared.includes(k)) && v !== ""));
      return call("POST", url, body);
    },
    onSuccess: (r: { sharedWithNetwork?: boolean; networkManageUrl?: string | null }) => { setManage(r?.sharedWithNetwork ? r.networkManageUrl ?? null : null); setSubmitted(true); },
  });
  const [manage, setManage] = useState<string | null>(null);

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-2 text-sm text-muted-foreground"><Droplets className="h-4 w-4 text-primary" /> Supplier emissions request, powered by Headwaters</div>
      </header>
      <main className="max-w-2xl mx-auto px-4 py-8 space-y-6">{children}</main>
    </div>
  );

  if (isLoading) return shell(<Loader2 className="h-6 w-6 animate-spin mx-auto" />);
  if (error || !data) return shell(<Card><CardContent className="py-8 text-center text-muted-foreground">{(error as Error)?.message ?? "This link is not valid."}</CardContent></Card>);
  if (submitted || data.locked) {
    return shell(
      <Card>
        <CardContent className="py-10 text-center space-y-3">
          <CheckCircle2 className="h-10 w-10 text-primary mx-auto" />
          <p className="text-lg font-medium">{data.locked ? "Your customer has already used your response." : "Thank you. Your figures were sent to " + data.requester + "."}</p>
          <p className="text-sm text-muted-foreground">{data.locked ? `Contact ${data.requester} if something needs to change.` : "You can reopen this link to correct them until your customer uses them."}</p>
          {manage && (
            <div className="rounded-md bg-primary/5 border border-primary/20 p-3 text-sm text-left">
              <p className="font-medium">Your figures are shared with the Headwaters network.</p>
              <p className="text-muted-foreground mt-1">Other Headwaters customers who buy from you can now reuse them. Manage or withdraw any time:</p>
              <a href={manage} className="text-primary underline break-all text-xs" data-testid="link-network-manage">{manage}</a>
            </div>
          )}
        </CardContent>
      </Card>,
    );
  }

  const due = data.dueDate ? new Date(data.dueDate).toLocaleDateString(undefined, { dateStyle: "long" }) : null;
  return shell(
    <>
      <div>
        <h1 className="text-2xl font-semibold">{data.requester} asked {data.supplierName} for emissions data</h1>
        <p className="text-muted-foreground mt-2">
          {data.requester} is preparing its greenhouse gas inventory. Your real figures replace an estimate based on what they spend with you,
          which usually overstates or understates your footprint. This takes about five minutes{due ? `, and they asked for it by ${due}` : ""}.
        </p>
        {data.message && <p className="mt-3 border-l-2 border-primary pl-3 text-sm">{data.message}</p>}
        {data.status === "responded" && <p className="mt-3 text-sm text-amber-700 dark:text-amber-400">You already responded. Submitting again replaces your earlier answer.</p>}
      </div>

      <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); submit.mutate(); }}>
        <Card>
          <CardHeader><CardTitle className="text-base">About your company</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="companyName">Company name *</Label><Input id="companyName" required value={String(form.companyName ?? "")} onChange={(e) => set("companyName", e.target.value)} data-testid="input-companyName" /></div>
            <div className="space-y-1"><Label htmlFor="contactName">Your name</Label><Input id="contactName" value={String(form.contactName ?? "")} onChange={(e) => set("contactName", e.target.value)} /></div>
            <Num id="reportingYear" label="Reporting year *" hint="The year your figures cover." form={form} set={set} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your emissions</CardTitle>
            <CardDescription>These follow the EFRAG Voluntary SME Standard (VSME) basic module, so you can reuse them for other customers.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <RadioGroup value={mode} onValueChange={(v) => setMode(v as typeof mode)} className="grid gap-2 sm:grid-cols-2">
              <Label className="flex items-start gap-2 rounded-md border p-3 cursor-pointer font-normal"><RadioGroupItem value="totals" className="mt-0.5" /><span><strong className="font-medium">Company totals</strong><br /><span className="text-xs text-muted-foreground">Scope 1, Scope 2 and revenue. {data.requester} allocates by its share of your revenue.</span></span></Label>
              <Label className="flex items-start gap-2 rounded-md border p-3 cursor-pointer font-normal"><RadioGroupItem value="allocated" className="mt-0.5" /><span><strong className="font-medium">Allocated to {data.requester}</strong><br /><span className="text-xs text-muted-foreground">You already calculate emissions per customer or per product.</span></span></Label>
            </RadioGroup>
            {mode === "allocated" ? (
              <Num id="allocatedTco2e" label={`Emissions allocated to ${data.requester} (tCO2e) *`} form={form} set={set} />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Num id="scope1Tco2e" label="Scope 1 (tCO2e) *" hint="Fuel burned and refrigerant leaks at your sites and in your vehicles." form={form} set={set} />
                <Num id="scope2MarketTco2e" label="Scope 2, market-based (tCO2e)" hint="Purchased electricity and heat, after renewable contracts." form={form} set={set} />
                <Num id="scope2LocationTco2e" label="Scope 2, location-based (tCO2e)" hint="Purchased electricity at the grid average. Give at least one Scope 2 figure." form={form} set={set} />
                <Num id="scope3Tco2e" label="Scope 3 (tCO2e), optional" hint="Your own supply chain. Leave blank if you have not measured it." form={form} set={set} />
                <Num id="revenue" label="Annual revenue *" form={form} set={set} />
                <div className="space-y-1">
                  <Label>Currency</Label>
                  <Select value={String(form.revenueCurrency)} onValueChange={(v) => set("revenueCurrency", v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "CHF", "SEK", "NOK", "DKK", "MXN", "BRL", "INR", "CNY"].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> How you measured it</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1">
              <Label>Method</Label>
              <Select value={String(form.methodology)} onValueChange={(v) => set("methodology", v)}>
                <SelectTrigger className="sm:max-w-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ghg_protocol">GHG Protocol Corporate Standard</SelectItem>
                  <SelectItem value="iso_14064">ISO 14064-1</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={!!form.thirdPartyVerified} onCheckedChange={(v) => set("thirdPartyVerified", !!v)} /> A third party verified these figures</label>
            {form.thirdPartyVerified && <div className="space-y-1 sm:max-w-sm"><Label htmlFor="verifier">Verifier</Label><Input id="verifier" value={String(form.verifier ?? "")} onChange={(e) => set("verifier", e.target.value)} /></div>}
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={!!form.hasReductionTarget} onCheckedChange={(v) => set("hasReductionTarget", !!v)} /> We have a public emissions reduction target</label>
            <div className="space-y-1"><Label htmlFor="notes">Anything your customer should know</Label><Textarea id="notes" rows={3} value={String(form.notes ?? "")} onChange={(e) => set("notes", e.target.value)} /></div>
            <div className="rounded-md border border-primary/30 bg-primary/5 p-3 space-y-2">
              <label className="flex items-start gap-2 text-sm cursor-pointer"><Checkbox checked={!!form.shareWithNetwork} onCheckedChange={(v) => set("shareWithNetwork", !!v)} data-testid="checkbox-share-network" className="mt-0.5" />
                <span><span className="font-medium">Answer once for all your customers.</span> Share these company-level figures with other Headwaters customers who buy from you, so you do not get asked again. Only these totals are shared, never any customer's details or what they buy. You can withdraw any time with a link we email you.</span>
              </label>
              {form.shareWithNetwork && <div className="space-y-1 sm:max-w-sm"><Label htmlFor="companyDomain">Your website (helps customers find you)</Label><Input id="companyDomain" value={String(form.companyDomain ?? "")} onChange={(e) => set("companyDomain", e.target.value)} placeholder="acme.com" /></div>}
            </div>
          </CardContent>
        </Card>

        {submit.error && <p className="text-sm text-destructive">{(submit.error as Error).message}</p>}
        <Button type="submit" size="lg" disabled={submit.isPending} data-testid="button-submit-supplier">
          {submit.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Send to {data.requester}
        </Button>
        <p className="text-xs text-muted-foreground">Only {data.requester} sees your answer. Headwaters does not share it with anyone else.</p>
      </form>
    </>,
  );
}

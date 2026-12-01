import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { CheckCircle2, Droplets, Globe, Loader2, ShieldOff } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface View { displayName: string; domain: string | null; reportingYear: number | null; thirdPartyVerified: boolean; timesApplied: number; revoked: boolean; response: { scope1Tco2e?: number; scope2MarketTco2e?: number; scope3Tco2e?: number; revenue?: number; revenueCurrency?: string } | null }

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "This link is not valid.");
  return data;
}
const n = (v?: number) => (v == null ? "-" : v.toLocaleString());

/** Public page where a supplier reviews or withdraws what they shared with the Headwaters network. */
export default function NetworkSupplierManage() {
  const { token } = useParams<{ token: string }>();
  const url = `/api/public/network-supplier/${token}`;
  const { data, error, isLoading, refetch } = useQuery<View>({ queryKey: [url], queryFn: () => call("GET", url), retry: false });
  const [done, setDone] = useState(false);
  const revoke = useMutation({ mutationFn: () => call("POST", `${url}/revoke`, {}), onSuccess: () => { setDone(true); refetch(); } });

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <header className="border-b"><div className="max-w-xl mx-auto px-4 py-3 flex items-center gap-2 text-sm text-muted-foreground"><Droplets className="h-4 w-4 text-primary" /> Headwaters supplier network</div></header>
      <main className="max-w-xl mx-auto px-4 py-8 space-y-6">{children}</main>
    </div>
  );
  if (isLoading) return shell(<Loader2 className="h-6 w-6 animate-spin mx-auto" />);
  if (error || !data) return shell(<Card><CardContent className="py-8 text-center text-muted-foreground">{(error as Error)?.message ?? "This link is not valid."}</CardContent></Card>);

  return shell(
    <>
      <div>
        <h1 className="text-2xl font-semibold flex items-center gap-2"><Globe className="h-6 w-6 text-primary" /> {data.displayName}</h1>
        <p className="text-muted-foreground mt-1">What you have shared with other Headwaters customers who buy from you. {data.domain ? data.domain + " · " : ""}{data.reportingYear ? `reporting year ${data.reportingYear}` : ""}.</p>
      </div>

      {data.revoked || done ? (
        <Card><CardContent className="py-10 text-center space-y-3">
          <ShieldOff className="h-10 w-10 text-muted-foreground mx-auto" />
          <p className="text-lg font-medium">Sharing is off.</p>
          <p className="text-sm text-muted-foreground">Your figures are no longer offered to other Headwaters customers. Inventories that already used them keep their records.</p>
        </CardContent></Card>
      ) : (
        <>
          <Card><CardContent className="py-5 space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Scope 1</span><span className="tabular-nums">{n(data.response?.scope1Tco2e)} tCO2e</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Scope 2 (market)</span><span className="tabular-nums">{n(data.response?.scope2MarketTco2e)} tCO2e</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Scope 3</span><span className="tabular-nums">{n(data.response?.scope3Tco2e)} tCO2e</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Revenue</span><span className="tabular-nums">{n(data.response?.revenue)} {data.response?.revenueCurrency ?? ""}</span></div>
            <div className="flex justify-between border-t pt-2"><span className="text-muted-foreground">Third-party verified</span><span>{data.thirdPartyVerified ? <CheckCircle2 className="h-4 w-4 text-primary inline" /> : "No"}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Reused by customers</span><span className="tabular-nums">{data.timesApplied}×</span></div>
          </CardContent></Card>
          <Card><CardContent className="py-5 flex flex-wrap items-center justify-between gap-3">
            <div><p className="font-medium">Stop sharing</p><p className="text-sm text-muted-foreground">Remove your figures from the network. This cannot be undone from here; you would need to share again through a new request.</p></div>
            <Button variant="destructive" disabled={revoke.isPending} onClick={() => revoke.mutate()} data-testid="button-revoke-network">{revoke.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Withdraw sharing</Button>
          </CardContent></Card>
        </>
      )}
    </>,
  );
}

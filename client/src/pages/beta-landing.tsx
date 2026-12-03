import { Link } from "wouter";
import { ArrowRight, ClipboardList, Droplets, FileSpreadsheet, ShieldCheck, UsersRound, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useAppConfig } from "@/hooks/use-app-config";
import { useAuth } from "@/hooks/use-auth";
import { queryClient } from "@/lib/queryClient";
import { useState } from "react";

export default function BetaLanding() {
  const { config } = useAppConfig();
  const { isAuthenticated } = useAuth();
  const [previewError, setPreviewError] = useState("");
  const [previewPending, setPreviewPending] = useState(false);

  async function enterPreview(path: "/api/auth/demo" | "/api/auth/demo-smb") {
    setPreviewPending(true);
    setPreviewError("");
    try {
      const response = await fetch(path, { method: "POST", credentials: "include" });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.message || "Preview sign-in is unavailable.");
      }
      const sessionCheck = await fetch("/api/auth/me", { credentials: "include", cache: "no-store" });
      if (!sessionCheck.ok) {
        throw new Error("Your browser did not keep the preview session. Open the preview in a new tab using the link below and try again.");
      }
      await queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
      window.location.assign("/");
    } catch (error) {
      setPreviewError(error instanceof Error ? error.message : "Preview sign-in failed.");
    } finally {
      setPreviewPending(false);
    }
  }

  return (
    <main className="min-h-[100dvh] bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 md:px-8" aria-label="Main navigation">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary"><Droplets className="h-5 w-5 text-primary-foreground" /></span>
            <span className="font-semibold tracking-tight">Headwaters <span className="font-normal text-muted-foreground">Carbon Accounting</span></span>
          </Link>
          <div className="flex items-center gap-2">
            <Link href="/data-checklist" className="hidden items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground sm:flex"><ClipboardList className="h-4 w-4" /> Data checklist</Link>
            <Link href="/help" className="hidden rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground sm:inline-flex">Help</Link>
            <Button asChild variant="ghost"><Link href={isAuthenticated ? "/" : "/login"}>{isAuthenticated ? "Open workspace" : "Sign in"}</Link></Button>
            {!isAuthenticated && <Button asChild><Link href="/register">Create account</Link></Button>}
          </div>
        </nav>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-16 md:grid-cols-[1.1fr_.9fr] md:px-8 md:py-24">
        <div>
          <Badge variant="outline" className="mb-6 rounded-full px-3 py-1 font-normal">Headwaters · closed beta</Badge>
          <h1 className="max-w-2xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl md:text-6xl">A clearer way to account for your carbon.</h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">A careful workspace for consultants and businesses to bring emissions data together, understand the choices behind a footprint, and keep the working record in one place.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            {!isAuthenticated && <Button asChild size="lg" className="gap-2"><Link href="/register">Join with an approved email <ArrowRight className="h-4 w-4" /></Link></Button>}
            <Button asChild size="lg" variant="outline" className="gap-2"><Link href="/data-checklist"><ClipboardList className="h-4 w-4" /> Get the data checklist</Link></Button>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">Free during the closed beta. No card required and no automatic charge.</p>
          {config.previewMode && !isAuthenticated && (
            <div className="mt-6 rounded-xl border border-primary/20 bg-primary/5 p-4" data-testid="development-preview">
              <h2 className="text-sm font-semibold">Development preview</h2>
              <p className="mt-1 text-sm text-muted-foreground">Open a sample workspace without creating an account.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button disabled={previewPending} onClick={() => enterPreview("/api/auth/demo")}>
                  {previewPending ? "Opening preview…" : "Preview consultant workspace"}
                </Button>
                <Button variant="outline" disabled={previewPending} onClick={() => enterPreview("/api/auth/demo-smb")}>
                  Preview business workspace
                </Button>
              </div>
              <a href="/" target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm text-primary underline underline-offset-4">
                Open preview in a new tab
              </a>
              {previewError && <p role="alert" className="mt-3 text-sm text-destructive">{previewError}</p>}
            </div>
          )}
        </div>
        <div className="relative">
          <div className="absolute -inset-5 -rotate-2 rounded-[2rem] bg-primary/5" />
          <Card className="relative overflow-hidden rounded-2xl border-primary/15 shadow-lg shadow-primary/5">
            <div className="flex items-center justify-between border-b px-5 py-4">
              <div><p className="text-xs uppercase tracking-[.16em] text-muted-foreground">Illustrative workspace</p><p className="mt-1 font-semibold">A working picture, not a black box</p></div>
              <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">Beta workspace</span>
            </div>
            <CardContent className="space-y-4 p-5">
              <div className="grid grid-cols-3 gap-3">
                {[["Scope 1", "Direct"], ["Scope 2", "Purchased energy"], ["Scope 3", "Value chain"]].map(([name, detail], index) => (
                  <div key={name} className="rounded-xl bg-muted/60 p-3">
                    <div className={`mb-5 h-1.5 rounded-full ${index === 0 ? "w-1/2 bg-primary/80" : index === 1 ? "w-3/4 bg-primary/50" : "w-2/3 bg-primary/30"}`} />
                    <p className="text-sm font-semibold">{name}</p><p className="mt-1 text-[11px] leading-snug text-muted-foreground">{detail}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border p-4">
                <div className="mb-4 flex items-center justify-between"><span className="text-sm font-medium">Recent activity</span><span className="text-xs text-muted-foreground">This workspace</span></div>
                <div className="space-y-3">
                  <div className="flex items-center gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><FileSpreadsheet className="h-4 w-4" /></span><span className="flex-1 text-sm">Electricity records added</span><span className="text-xs text-muted-foreground">Reviewed</span></div>
                  <div className="flex items-center gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground"><ShieldCheck className="h-4 w-4" /></span><span className="flex-1 text-sm">Methodology notes saved</span><span className="text-xs text-muted-foreground">Today</span></div>
                </div>
              </div>
              <p className="border-l-2 border-primary/30 pl-3 text-xs leading-relaxed text-muted-foreground">Review source data, factors, and assumptions before using any calculated result.</p>
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="border-y bg-muted/25">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 md:grid-cols-[.7fr_1.3fr] md:px-8">
          <div><p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">An invitation to help shape it</p><h2 className="mt-3 text-2xl font-semibold tracking-tight">A small cohort. Real workflows.</h2></div>
          <div className="grid gap-6 sm:grid-cols-3">
            <div><UsersRound className="h-5 w-5 text-primary" /><h3 className="mt-3 font-medium">For consultants</h3><p className="mt-1 text-sm leading-relaxed text-muted-foreground">Organize multiple client workspaces and keep each engagement's data and notes together.</p></div>
            <div><FileSpreadsheet className="h-5 w-5 text-primary" /><h3 className="mt-3 font-medium">For businesses</h3><p className="mt-1 text-sm leading-relaxed text-muted-foreground">Build a practical record of activity data across the emissions categories you track.</p></div>
            <div><WalletCards className="h-5 w-5 text-primary" /><h3 className="mt-3 font-medium">Beta access is free</h3><p className="mt-1 text-sm leading-relaxed text-muted-foreground">No payment card is collected for beta access. There is no automatic enrollment or charge.</p></div>
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-2 md:px-8">
        <div><Badge variant="secondary" className="mb-4">Start with the source material</Badge><h2 className="text-3xl font-semibold tracking-tight">Good accounting starts before the calculation.</h2><p className="mt-4 leading-relaxed text-muted-foreground">Gather bills, fuel records, travel information, and the context behind each number. The checklist helps you prepare at your own pace, whether you are setting up a company workspace or supporting clients.</p><Link href="/data-checklist" className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline">Open the data checklist <ArrowRight className="h-4 w-4" /></Link></div>
        <Card className="bg-card/70"><CardContent className="p-6"><p className="text-sm font-medium">What you can explore</p><ul className="mt-4 space-y-3 text-sm text-muted-foreground">{["Scope-based activity tracking and emission-factor selection", "Data import and review workflows", "Reports with calculation context and methodology notes", "A record of changes to support your internal review"].map((item) => <li key={item} className="flex gap-3"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />{item}</li>)}</ul><p className="mt-5 border-t pt-4 text-xs leading-relaxed text-muted-foreground">Outputs are working materials. Review inputs, boundaries, factors, and assumptions for your use case.</p></CardContent></Card>
      </section>

      <section className="bg-primary text-primary-foreground">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-12 md:flex-row md:items-center md:justify-between md:px-8">
          <div><p className="text-sm text-primary-foreground/70">Closed beta access</p><h2 className="mt-1 text-2xl font-semibold tracking-tight">Help make the workflow more useful.</h2><p className="mt-2 max-w-xl text-sm leading-relaxed text-primary-foreground/75">Sign up with an approved email address to join the tester cohort. For a hands-on overview, visit Help.</p></div>
          <div className="flex flex-wrap gap-3">{!isAuthenticated && <Button asChild variant="secondary" size="lg"><Link href="/register">Create beta account <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>}<Button asChild variant="outline" size="lg" className="border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10"><Link href="/help">Visit Help</Link></Button></div>
        </div>
      </section>
      <footer className="border-t px-5 py-6 text-xs text-muted-foreground"><div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3"><span>Headwaters Carbon Accounting · Closed beta</span><div className="flex gap-4"><Link href="/terms" className="hover:text-foreground">Terms</Link><Link href="/privacy" className="hover:text-foreground">Privacy</Link><Link href="/help" className="hover:text-foreground">Help</Link></div></div></footer>
    </main>
  );
}

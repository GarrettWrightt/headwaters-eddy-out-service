import { Link } from "wouter";
import { Check, Droplets, Layers, Link2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppConfig } from "@/hooks/use-app-config";
import { useAuth } from "@/hooks/use-auth";
import { queryClient } from "@/lib/queryClient";
import { useEffect, useState } from "react";

// A sample small-business inventory. Illustrative numbers only; a real
// workspace starts empty. These match the demo "Greenfield Bakeries" figures
// so the landing and the in-app demo tell the same story.
const LEDGER = [
  { activity: "Grid electricity", scope: 2, source: "Utility bills", kg: 55.5 },
  { activity: "Natural gas, ovens", scope: 1, source: "Gas meter", kg: 30.1 },
  { activity: "Delivery fleet diesel", scope: 1, source: "Fuel receipts", kg: 14.5 },
  { activity: "Business flights", scope: 3, source: "Travel log", kg: 22.0 },
  { activity: "Purchased ingredients", scope: 3, source: "Supplier spend", kg: 80.6 },
];
const TOTAL = 202.7;
const SCOPE_VAR: Record<number, string> = { 1: "var(--chart-1)", 2: "var(--chart-2)", 3: "var(--chart-3)" };

function useCountUp(target: number, ms = 900) {
  const [value, setValue] = useState(target);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setValue(target); return; }
    setValue(0);
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Number((target * eased).toFixed(1)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

export default function BetaLanding() {
  const { config } = useAppConfig();
  const { isAuthenticated } = useAuth();
  const [previewError, setPreviewError] = useState("");
  const [previewPending, setPreviewPending] = useState(false);
  const total = useCountUp(TOTAL);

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
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur">
        <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 md:px-8" aria-label="Main navigation">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary"><Droplets className="h-[18px] w-[18px] text-primary-foreground" /></span>
            <span className="font-serif text-xl font-medium tracking-tight">Headwaters</span>
          </Link>
          <div className="flex items-center gap-1.5">
            <Link href="/data-checklist" className="hidden rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground sm:inline-flex">Data checklist</Link>
            <Link href="/help" className="hidden rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground sm:inline-flex">Help</Link>
            <Button asChild variant="ghost"><Link href={isAuthenticated ? "/" : "/login"}>{isAuthenticated ? "Open workspace" : "Sign in"}</Link></Button>
            {!isAuthenticated && <Button asChild><Link href="/register">Create account</Link></Button>}
          </div>
        </nav>
      </header>

      {/* Hero: the claim on the left, the worksheet it refers to on the right. */}
      <section className="mx-auto grid max-w-6xl items-center gap-x-12 gap-y-12 px-4 py-14 sm:px-6 md:grid-cols-[0.92fr_1.08fr] md:px-8 md:py-24">
        <div className="max-w-xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/5 px-3 py-1 text-[13px] font-medium text-primary">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" /> Closed beta
          </span>
          <h1 className="mt-6 font-serif text-[2.6rem] font-medium leading-[1.04] tracking-[-0.015em] text-foreground sm:text-5xl md:text-[3.4rem]">
            Know your footprint.<br />Show your work.
          </h1>
          <p className="mt-6 text-lg leading-relaxed text-muted-foreground">
            Headwaters is a workspace for building a greenhouse-gas inventory you can defend. Every number ties back to the bill, meter, or receipt it came from, so anyone reviewing it can follow the trail. Built for small businesses and the consultants who guide them.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {!isAuthenticated && <Button asChild size="lg"><Link href="/register">Create your account</Link></Button>}
            <Button asChild size="lg" variant="outline"><Link href="/data-checklist">Open the data checklist</Link></Button>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">Approved emails only during the closed beta. Free, and no card required.</p>

          {config.previewMode && !isAuthenticated && (
            <div className="mt-8 border-t border-border/70 pt-6" data-testid="development-preview">
              <h2 className="font-serif text-lg font-medium">Look around first</h2>
              <p className="mt-1 text-sm text-muted-foreground">Open a sample workspace with example data. No account needed.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button disabled={previewPending} onClick={() => enterPreview("/api/auth/demo-smb")}>
                  {previewPending ? "Opening…" : "Preview a business workspace"}
                </Button>
                <Button variant="outline" disabled={previewPending} onClick={() => enterPreview("/api/auth/demo")}>
                  Preview a consultant workspace
                </Button>
              </div>
              <a href="/" target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm text-primary underline underline-offset-4">
                Open the preview in a new tab
              </a>
              {previewError && <p role="alert" className="mt-3 text-sm text-destructive">{previewError}</p>}
            </div>
          )}
        </div>

        {/* The worksheet. A page from an inventory, not a product screenshot. */}
        <figure className="relative">
          <div className="pointer-events-none absolute -right-3 -top-3 hidden h-full w-full rounded-2xl border border-border/60 md:block" aria-hidden="true" />
          <div className="relative overflow-hidden rounded-2xl border border-card-border bg-card shadow-soft-lg">
            <div className="flex items-baseline justify-between gap-3 border-b border-border/70 px-5 py-4 sm:px-7">
              <div>
                <p className="font-serif text-lg font-medium leading-tight">Greenfield Bakeries</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">2025 inventory, sample data</p>
              </div>
              <span className="whitespace-nowrap text-[13px] text-muted-foreground">tCO<sub>2</sub>e</span>
            </div>

            <div className="px-2 py-1 sm:px-4">
              {LEDGER.map((row) => (
                <div key={row.activity} className="grid grid-cols-[1fr_auto] items-center gap-x-4 border-b border-border/55 px-3 py-3 sm:grid-cols-[1.4fr_auto_auto]">
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-medium text-foreground">{row.activity}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                      <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: `hsl(${SCOPE_VAR[row.scope]})` }} />
                      Scope {row.scope}
                    </p>
                  </div>
                  <p className="hidden text-[13px] text-muted-foreground sm:block">{row.source}</p>
                  <p className="text-right font-mono text-[15px] tabular-nums text-foreground">{row.kg.toFixed(1)}</p>
                </div>
              ))}
            </div>

            <div className="flex items-end justify-between gap-4 px-5 py-5 sm:px-7">
              <div>
                <p className="text-[13px] text-muted-foreground">Total footprint</p>
                <p className="mt-1 text-[13px] text-muted-foreground">Scopes 1, 2, and 3</p>
              </div>
              <div
                className="border-b-4 border-double pb-1 text-right"
                style={{ borderColor: "hsl(var(--chart-2))" }}
                aria-label={`Total footprint ${TOTAL.toFixed(1)} tonnes CO2 equivalent`}
              >
                <span className="font-serif text-[2.6rem] font-medium leading-none tracking-tight tabular-nums text-foreground">{total.toFixed(1)}</span>
                <span className="ml-2 text-sm text-muted-foreground">tCO<sub>2</sub>e</span>
              </div>
            </div>
          </div>
          <figcaption className="mt-3 pl-1 text-[12.5px] text-muted-foreground">Illustrative. Your workspace starts empty, and every figure keeps a link to its source.</figcaption>
        </figure>
      </section>

      {/* Three things that make the record trustworthy. Ruled columns, not cards. */}
      <section className="border-y border-border/70 bg-card/40">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 md:px-8">
          <h2 className="max-w-2xl font-serif text-[1.7rem] font-medium leading-tight tracking-tight">A record someone else can check.</h2>
          <div className="mt-9 grid gap-px overflow-hidden rounded-xl border border-border/70 bg-border/70 sm:grid-cols-3">
            {[
              { icon: Link2, title: "Traceable by design", body: "Every figure links to the document it came from, so a reviewer can follow any number back to its source." },
              { icon: Layers, title: "Scopes 1, 2, and 3 together", body: "One record for direct emissions, purchased energy, and the value chain, with the method behind each kept alongside it." },
              { icon: ShieldCheck, title: "Free during the closed beta", body: "No card, no automatic charge. Approved testers get the full workspace while we shape it with them." },
            ].map(({ icon: Icon, title, body }) => (
              <div key={title} className="bg-background px-6 py-7">
                <Icon className="h-[22px] w-[22px] text-primary" strokeWidth={1.75} />
                <h3 className="mt-4 font-serif text-lg font-medium">{title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Preparation section, paired with the actual checklist. */}
      <section className="mx-auto grid max-w-6xl items-start gap-10 px-4 py-16 sm:px-6 md:grid-cols-2 md:px-8">
        <div>
          <h2 className="font-serif text-[1.9rem] font-medium leading-[1.12] tracking-tight">Good accounting starts before the calculation.</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
            The hard part is rarely the math. It is gathering the bills, fuel records, travel, and supplier spend, and knowing which number belongs where. The checklist walks you through it at your own pace, whether you are setting up one company or supporting several clients.
          </p>
          <Link href="/data-checklist" className="mt-5 inline-flex text-[15px] font-medium text-primary underline-offset-4 hover:underline">Open the data checklist</Link>
        </div>
        <div className="rounded-xl border border-card-border bg-card p-6 sm:p-7">
          <p className="font-serif text-[15px] font-medium">Before you start, gather</p>
          <ul className="mt-4 space-y-3">
            {["Utility bills for the last 12 months", "Fuel and fleet records", "Business travel and commuting", "Purchased goods and supplier spend", "Refrigerant top-ups and leaks"].map((item) => (
              <li key={item} className="flex items-start gap-3 text-[15px] text-foreground">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-primary/5 text-primary"><Check className="h-3.5 w-3.5" strokeWidth={2.5} /></span>
                {item}
              </li>
            ))}
          </ul>
          <p className="mt-5 border-t border-border/60 pt-4 text-[13px] leading-relaxed text-muted-foreground">You will not have everything on day one. Start with what you have and fill the gaps as you go.</p>
        </div>
      </section>

      {/* Who it is for. Two columns divided by a rule, not two cards. */}
      <section className="border-t border-border/70">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 md:gap-0 md:divide-x md:divide-border/70 md:px-8">
          <div className="md:pr-12">
            <h3 className="font-serif text-xl font-medium">For consultants</h3>
            <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">Keep each engagement in its own workspace, with its data, factors, and notes together. Move between clients without losing the thread, and hand over a record that stands up to review.</p>
          </div>
          <div className="md:pl-12">
            <h3 className="font-serif text-xl font-medium">For in-house teams</h3>
            <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">Build one careful record of your company's activity across the categories you report. See where the footprint comes from, and keep the working notes that explain each figure.</p>
          </div>
        </div>
      </section>

      {/* Close. */}
      <section className="bg-primary text-primary-foreground">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-14 sm:px-6 md:flex-row md:items-center md:justify-between md:px-8">
          <div>
            <h2 className="font-serif text-[1.8rem] font-medium leading-tight tracking-tight">Join the closed beta.</h2>
            <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-primary-foreground/80">Sign up with an approved email to get the full workspace. For a hands-on tour, start with Help.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {!isAuthenticated && <Button asChild variant="secondary" size="lg"><Link href="/register">Create beta account</Link></Button>}
            <Button asChild variant="outline" size="lg" className="border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"><Link href="/help">Visit Help</Link></Button>
          </div>
        </div>
      </section>

      <footer className="border-t border-border/70 px-4 py-7 text-[13px] text-muted-foreground sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2"><Droplets className="h-4 w-4 text-primary" /> Headwaters Carbon Accounting</span>
          <div className="flex gap-5">
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/help" className="hover:text-foreground">Help</Link>
          </div>
        </div>
      </footer>
    </main>
  );
}

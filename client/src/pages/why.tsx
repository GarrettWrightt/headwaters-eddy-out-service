import { Link } from "wouter";
import { ArrowRight, BadgeCheck, CalendarClock, FileCheck2, Network, Plug, ShieldCheck, Sparkles, Trophy, Users } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

interface Diff {
  icon: typeof Network;
  title: string;
  tag: string;
  what: string;
  teeth: string;
  cta?: { label: string; href: string };
}

const GROUPS: Array<{ heading: string; blurb: string; items: Diff[] }> = [
  {
    heading: "It gets stronger the longer you use it",
    blurb: "These compound. Every client, supplier answer and signed-off year makes the next one faster and makes a rival's empty tool look thin.",
    items: [
      {
        icon: Network, title: "Two-sided supplier network", tag: "Consent-based data moat",
        what: "A supplier answers one data request and, if they opt in, their company figures join a shared network. Any Headwaters firm that buys from that supplier searches by name, confirms it is theirs, and reuses the figures allocated to their own spend. The supplier manages or withdraws their sharing from one link, and no buyer ever sees another buyer's spend.",
        teeth: "Scope 3 is where consultants burn the most hours, and the same supplier answers the same questions for every firm that buys from them. Here they answer once for everyone. The network spans firms, so each supplier a rival would have to chase is already in yours, and every opted-in answer makes the next firm's Scope 3 cheaper and the whole network harder to leave.",
        cta: { label: "See your supplier network", href: "/clients" },
      },
      {
        icon: Trophy, title: "Anonymous industry benchmarking", tag: "Network data",
        what: "Each signed-off inventory contributes an anonymized intensity figure. Any client is then ranked against its own industry across every Headwaters user.",
        teeth: "A new competitor has no benchmark on day one. Yours sharpens with every inventory. Clients stay for the one number they cannot get anywhere else: where they rank against their peers, and what it takes to move up.",
        cta: { label: "Turn on benchmarking", href: "/settings/organization" },
      },
      {
        icon: Plug, title: "Connected feeds and years of history", tag: "Data gravity",
        what: "Pull data in automatically from a script, a utility webhook or a meter, and keep every bill, factor snapshot and signed-off year in one place.",
        teeth: "Three years in, a client has an auditable history that is painful to rebuild elsewhere. Once data flows in automatically, re-entering it by hand in another tool is a wall nobody climbs.",
        cta: { label: "Set up a feed", href: "/import" },
      },
    ],
  },
  {
    heading: "It keeps clients compliant and audit-proof",
    blurb: "The work regulators and auditors require, built in. Missing a legal filing is the fear that retains a client harder than any feature.",
    items: [
      {
        icon: CalendarClock, title: "Compliance deadline engine", tag: "Never miss a filing",
        what: "Track each client's obligations (California SB 253, EU CSRD and VSME, CDP, UK SECR and more) with a due date each, and get reminded in your inbox before every date.",
        teeth: "Switching tools two months before a mandatory filing is unthinkable. Headwaters becomes the thing that keeps every client on the right side of the law, on time.",
        cta: { label: "Open compliance deadlines", href: "/compliance" },
      },
      {
        icon: FileCheck2, title: "Assurance-ready evidence", tag: "Audit-proof",
        what: "Every number traces to a record. One click produces an assurance pack and an evidence index that lists each entry with its factor, the exact source cell, the evidence on file, and the sign-off record.",
        teeth: "Limited assurance is already required under the EU CSRD and spreading. Once an auditor has signed off a client's trail in Headwaters, leaving means redoing assurance prep from scratch, which no finance team wants to do twice.",
      },
      {
        icon: ShieldCheck, title: "A factor library you can defend", tag: "Trust",
        what: "Every one of the thousands of emission factors traces to a government or standards file, with the file, sheet, cell and a checksum recorded. An automated test re-checks them on every release.",
        teeth: "Most tools wave their hands at where their factors come from. Yours shows the receipt. Auditors prefer provenance, and a competitor cannot cheaply redo the verification work.",
        cta: { label: "Browse the factor library", href: "/emission-factors" },
      },
    ],
  },
  {
    heading: "It is your brand and your service",
    blurb: "The client is your customer, not a tool's. The relationship and the brand sit with you.",
    items: [
      {
        icon: BadgeCheck, title: "White-label, under your name", tag: "Your brand",
        what: "Reports, the client portal and the share pages carry your logo, colour and firm name. The Headwaters name can be removed entirely.",
        teeth: "Clients never go shopping for a carbon tool, because they do not know they are using one. The brand equity accrues to you, which protects the relationship from any outside competitor.",
        cta: { label: "Set up your branding", href: "/settings/organization" },
      },
      {
        icon: Users, title: "You are the support, built into the software", tag: "Service moat",
        what: "Clients get their own portal, data requests and reminders. You stay the expert they lean on, and the software makes your answers instant.",
        teeth: "A client who relies on you plus a tool that captures your methodology cannot picture leaving. Every screening decision, template and reduction plan you build is your playbook, living in the product.",
        cta: { label: "Invite a client to their portal", href: "/clients" },
      },
    ],
  },
];

/** Why Headwaters: the differentiators that make it hard to switch away from. */
export default function Why() {
  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2"><Sparkles className="h-7 w-7 text-primary" /> Why Headwaters is different</h1>
        <p className="text-muted-foreground mt-2 max-w-2xl">Carbon tools look alike on a feature list. These are the things that get stronger the more you use them, keep your clients compliant and audit-proof, and put your brand in front of theirs. Together they are why a client stays.</p>
      </div>

      {GROUPS.map((g) => (
        <section key={g.heading} className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold">{g.heading}</h2>
            <p className="text-sm text-muted-foreground mt-1 max-w-2xl">{g.blurb}</p>
          </div>
          <div className="grid gap-4">
            {g.items.map((d) => (
              <Card key={d.title}>
                <CardContent className="py-5 flex gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10"><d.icon className="h-5 w-5 text-primary" /></div>
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold">{d.title}</h3>
                      <span className="text-[11px] uppercase tracking-wide font-medium text-primary bg-primary/10 rounded-full px-2 py-0.5">{d.tag}</span>
                    </div>
                    <p className="text-sm">{d.what}</p>
                    <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Why it has teeth: </span>{d.teeth}</p>
                    {d.cta && (
                      <Link href={d.cta.href} className="inline-flex items-center gap-1 text-sm text-primary hover:underline pt-0.5">{d.cta.label} <ArrowRight className="h-3.5 w-3.5" /></Link>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      ))}

      <p className="text-xs text-muted-foreground border-t pt-4">Headwaters tracks deadlines and prepares evidence; it is not legal advice or an assurance opinion. Confirm regulations and dates with each regulator.</p>
    </div>
  );
}

import { useState } from "react";
import { useParams, useLocation, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Medallion, toneForIndex } from "@/components/ui/medallion";
import { useAuth } from "@/hooks/use-auth";
import { openAssistant } from "@/components/assistant-widget";
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Check,
  CheckCircle2,
  Lightbulb,
  Users,
  Sparkles,
  HelpCircle,
  MessageCircle,
  Compass,
  FolderPlus,
} from "lucide-react";
import type { Project } from "@shared/schema";
import { getGuide, type Guide } from "@/lib/walkthroughs";

/**
 * The call-to-action. A "link" guide goes straight to its tool. A "project"
 * guide lives inside one inventory, so we offer a project picker first and
 * never send someone to a broken page.
 */
function GuideAction({ guide }: { guide: Guide }) {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [chosen, setChosen] = useState<string>("");

  const projectScoped = guide.cta.kind === "project";
  const { data: projects, isLoading } = useQuery<Project[]>({
    queryKey: ["/api/projects"],
    enabled: projectScoped,
  });

  if (guide.cta.kind === "link") {
    return (
      <Button asChild size="lg" className="gap-2" data-testid="button-guide-cta">
        <Link href={guide.cta.href}>
          {guide.cta.label} <ArrowRight className="h-4 w-4" />
        </Link>
      </Button>
    );
  }

  const cta = guide.cta; // kind === "project"

  if (isLoading) {
    return <Skeleton className="h-11 w-56" />;
  }

  const list = projects || [];
  // Prefer the user's own company project when there is one, else the first.
  const direct = list.find((p) => p.clientId === user?.companyClientId);
  const companyProjectId = direct?.id ?? list[0]?.id ?? "";

  if (list.length === 0) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {cta.noProjectHint || "This tool works inside a project. Create one first."}
        </p>
        <Button asChild size="lg" variant="outline" className="gap-2" data-testid="button-guide-cta-create">
          <Link href="/guided">
            <FolderPlus className="h-4 w-4" /> Start a footprint
          </Link>
        </Button>
      </div>
    );
  }

  if (list.length === 1) {
    return (
      <Button
        size="lg"
        className="gap-2"
        onClick={() => navigate(cta.path(list[0].id))}
        data-testid="button-guide-cta"
      >
        {cta.label} <ArrowRight className="h-4 w-4" />
      </Button>
    );
  }

  const selected = chosen || companyProjectId;
  return (
    <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
      <Select value={selected} onValueChange={setChosen}>
        <SelectTrigger className="w-full sm:w-64" data-testid="select-guide-project">
          <SelectValue placeholder="Choose a project" />
        </SelectTrigger>
        <SelectContent>
          {list.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        size="lg"
        className="gap-2 shrink-0"
        disabled={!selected}
        onClick={() => selected && navigate(cta.path(selected))}
        data-testid="button-guide-cta"
      >
        {cta.label} <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

function RelatedGuides({ ids }: { ids: string[] }) {
  const related = ids.map(getGuide).filter((g): g is Guide => !!g);
  if (related.length === 0) return null;
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">Keep going</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {related.map((g, i) => (
          <Link key={g.id} href={`/guides/${g.id}`}>
            <Card className="hover-elevate cursor-pointer h-full" data-testid={`card-related-${g.id}`}>
              <CardContent className="p-4 flex items-center gap-3">
                <Medallion icon={g.icon} tone={toneForIndex(i + 1)} />
                <div className="min-w-0">
                  <h3 className="font-medium text-sm leading-snug">{g.title}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{g.tagline}</p>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-foreground ml-auto shrink-0" />
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}

/** One deliverable's walkthrough: what it is, what to gather, the steps, and the way in. */
export default function GuideDetail() {
  const { id } = useParams<{ id: string }>();
  const guide = id ? getGuide(id) : undefined;

  if (!guide) {
    return (
      <div className="p-4 md:p-8 max-w-2xl mx-auto">
        <Card>
          <CardContent className="p-8 text-center space-y-4">
            <Compass className="h-10 w-10 mx-auto text-muted-foreground" />
            <div>
              <h1 className="text-xl font-semibold">That guide does not exist</h1>
              <p className="text-sm text-muted-foreground mt-1">It may have moved. Browse all the guides instead.</p>
            </div>
            <Button asChild variant="outline">
              <Link href="/guides">
                <ArrowLeft className="h-4 w-4 mr-1" /> All guides
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-[760px] mx-auto space-y-8">
      {/* Back */}
      <Link
        href="/guides"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        data-testid="link-back-to-guides"
      >
        <ArrowLeft className="h-4 w-4" /> All guides
      </Link>

      {/* Hero */}
      <div className="space-y-4">
        <div className="flex items-start gap-4">
          <Medallion icon={guide.icon} tone="forest" size="lg" className="scale-110 mt-1" />
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight" data-testid="text-guide-title">
              {guide.title}
            </h1>
            <p className="text-muted-foreground mt-1.5 leading-relaxed">{guide.tagline}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="secondary" className="gap-1 font-normal">
            <Clock className="h-3 w-3" /> {guide.time}
          </Badge>
          <Badge variant="outline" className="font-normal">{guide.effort}</Badge>
        </div>
      </div>

      {/* In plain English */}
      <Card className="bg-primary/5 border-primary/15">
        <CardContent className="p-5 flex gap-3">
          <Sparkles className="h-5 w-5 text-primary shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary mb-1">In plain English</p>
            <p className="text-sm leading-relaxed">{guide.plainEnglish}</p>
          </div>
        </CardContent>
      </Card>

      {/* Who it's for */}
      <div className="flex gap-3 text-sm">
        <Users className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
        <p className="text-muted-foreground leading-relaxed">
          <span className="font-medium text-foreground">Who this is for. </span>
          {guide.whoFor}
        </p>
      </div>

      {/* What you'll need */}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Before you start, have this ready</h2>
        <Card>
          <CardContent className="p-5">
            <ul className="space-y-2.5">
              {guide.youllNeed.map((item, i) => (
                <li key={i} className="flex gap-3 text-sm" data-testid={`guide-need-${i}`}>
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-chart-1/15 text-chart-1 mt-0.5">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Steps */}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">The steps</h2>
        <ol className="space-y-0">
          {guide.steps.map((step, i) => {
            const last = i === guide.steps.length - 1;
            return (
              <li key={i} className="flex gap-4" data-testid={`guide-step-${i}`}>
                {/* Number + connector */}
                <div className="flex flex-col items-center">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary text-sm font-semibold">
                    {i + 1}
                  </span>
                  {!last && <span className="w-px flex-1 bg-border my-1" />}
                </div>
                {/* Content */}
                <div className={last ? "pb-1" : "pb-6"}>
                  <h3 className="font-semibold leading-snug">{step.title}</h3>
                  <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">{step.body}</p>
                  {step.tip && (
                    <div className="mt-2.5 flex gap-2 rounded-lg bg-chart-2/10 border border-chart-2/20 px-3 py-2">
                      <Lightbulb className="h-4 w-4 text-chart-2 shrink-0 mt-0.5" />
                      <p className="text-xs text-foreground/80 leading-relaxed">{step.tip}</p>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Outcome + CTA */}
      <Card className="border-chart-1/25 bg-chart-1/5">
        <CardContent className="p-6 space-y-4">
          <div className="flex gap-3">
            <CheckCircle2 className="h-5 w-5 text-chart-1 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-chart-1 mb-1">What you will end up with</p>
              <p className="text-sm leading-relaxed">{guide.outcome}</p>
            </div>
          </div>
          <div className="pt-1">
            <GuideAction guide={guide} />
          </div>
        </CardContent>
      </Card>

      {/* FAQ */}
      {guide.faqs && guide.faqs.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <HelpCircle className="h-5 w-5 text-muted-foreground" /> Common questions
          </h2>
          <Card>
            <CardContent className="py-1">
              <Accordion type="single" collapsible className="w-full">
                {guide.faqs.map((f, i) => (
                  <AccordionItem key={i} value={`faq-${i}`} data-testid={`guide-faq-${i}`}>
                    <AccordionTrigger className="text-left text-sm">{f.q}</AccordionTrigger>
                    <AccordionContent className="text-sm text-muted-foreground leading-relaxed">
                      {f.a}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Related */}
      {guide.related && guide.related.length > 0 && <RelatedGuides ids={guide.related} />}

      {/* Assistant */}
      <Card className="bg-muted/40 border-dashed">
        <CardContent className="p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <MessageCircle className="h-5 w-5 text-primary shrink-0" />
            <p className="text-sm text-muted-foreground">
              Hit a snag on a step? Ask the assistant exactly where you are stuck.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => openAssistant(`I'm following the "${guide.title}" guide and need help with `)}
            data-testid="button-guide-assistant"
          >
            Ask
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

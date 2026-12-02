import { useState, useMemo } from "react";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Medallion, toneForIndex } from "@/components/ui/medallion";
import { useAuth } from "@/hooks/use-auth";
import { openAssistant } from "@/components/assistant-widget";
import { Search, ArrowRight, Clock, Compass, MessageCircle, Sparkles } from "lucide-react";
import {
  guidesForAudience,
  groupByCategory,
  getGuide,
  type Guide,
} from "@/lib/walkthroughs";

/** A short, hand-drawn underline that sits under one word in the heading. */
function HandUnderline({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      width="100%"
      height="10"
      viewBox="0 0 200 10"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M2 7.5C40 3 92 2.5 134 4.5c38 1.8 48 2.6 64 1"
        stroke="hsl(var(--chart-3))"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function GuideCard({ guide, index }: { guide: Guide; index: number }) {
  return (
    <Link href={`/guides/${guide.id}`}>
      <Card
        className="group hover-elevate cursor-pointer h-full transition-colors"
        data-testid={`card-guide-${guide.id}`}
      >
        <CardContent className="p-5 flex gap-4 h-full">
          <Medallion icon={guide.icon} tone={toneForIndex(index)} size="lg" className="mt-0.5" />
          <div className="flex flex-col min-w-0 flex-1">
            <h3 className="font-semibold leading-snug">{guide.title}</h3>
            <p className="text-sm text-muted-foreground mt-1 leading-relaxed">{guide.tagline}</p>
            <div className="flex items-center gap-2 mt-3 flex-wrap">
              <Badge variant="secondary" className="gap-1 text-[11px] font-normal">
                <Clock className="h-3 w-3" /> {guide.time}
              </Badge>
              <Badge variant="outline" className="text-[11px] font-normal">{guide.effort}</Badge>
            </div>
            <div className="flex items-center gap-1 text-sm text-primary mt-3 pt-1 font-medium">
              See the walkthrough
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </div>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

/** The Guides hub: "What would you like to make?" — one front door to every deliverable. */
export default function Guides() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");

  const visible = useMemo(() => guidesForAudience(user?.userType), [user?.userType]);

  const filtered = useMemo(() => {
    const s = search.toLowerCase().trim();
    if (!s) return visible;
    return visible.filter(
      (g) =>
        g.title.toLowerCase().includes(s) ||
        g.tagline.toLowerCase().includes(s) ||
        g.plainEnglish.toLowerCase().includes(s),
    );
  }, [search, visible]);

  const sections = useMemo(() => groupByCategory(filtered), [filtered]);
  const footprint = getGuide("footprint");

  // A running index gives every card across the page a rotating medallion tone.
  let cardIndex = 0;

  return (
    <div className="p-4 md:p-8 space-y-8 max-w-[1100px] mx-auto">
      {/* Header */}
      <div className="max-w-2xl">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-primary bg-primary/10 rounded-full px-3 py-1 mb-4">
          <Compass className="h-3.5 w-3.5" /> Step-by-step guides
        </div>
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight" data-testid="text-guides-title">
          What would you like to{" "}
          <span className="relative inline-block">
            make
            <span className="absolute left-0 right-0 -bottom-1">
              <HandUnderline />
            </span>
          </span>
          ?
        </h1>
        <p className="text-muted-foreground mt-4 leading-relaxed">
          Pick what you need and we will walk you through it, one plain step at a time. No jargon,
          no guessing which button to press. Each guide tells you what to gather, what to do, and
          what you end up with.
        </p>
      </div>

      {/* First-timer nudge */}
      {footprint && !search && (
        <Link href={`/guides/${footprint.id}`}>
          <Card
            className="hover-elevate cursor-pointer border-primary/20 bg-primary/5"
            data-testid="card-guide-start-here"
          >
            <CardContent className="p-5 flex items-center gap-4">
              <Medallion icon={Sparkles} tone="forest" size="lg" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">New here? Start with this</p>
                <h3 className="font-semibold mt-0.5">{footprint.title}</h3>
                <p className="text-sm text-muted-foreground mt-0.5">{footprint.plainEnglish}</p>
              </div>
              <ArrowRight className="h-5 w-5 text-primary shrink-0" />
            </CardContent>
          </Card>
        </Link>
      )}

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search the guides…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
          data-testid="input-search-guides"
        />
      </div>

      {/* Sections */}
      {sections.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center space-y-3">
            <Compass className="h-8 w-8 mx-auto text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              No guide matches that. Try another word, or ask the assistant.
            </p>
            <button
              type="button"
              onClick={() => openAssistant(search)}
              className="text-sm text-primary font-medium hover:underline"
              data-testid="button-guides-ask-assistant"
            >
              Ask the assistant
            </button>
          </CardContent>
        </Card>
      ) : (
        sections.map(({ category, guides }) => (
          <section key={category.id} className="space-y-4" data-testid={`section-guides-${category.id}`}>
            <div>
              <h2 className="text-xl font-semibold tracking-tight">{category.label}</h2>
              <p className="text-sm text-muted-foreground mt-1">{category.blurb}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {guides.map((guide) => (
                <GuideCard key={guide.id} guide={guide} index={cardIndex++} />
              ))}
            </div>
          </section>
        ))
      )}

      {/* Help footer */}
      <Card className="bg-muted/40 border-dashed">
        <CardContent className="p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Medallion icon={MessageCircle} tone="ochre" />
            <div>
              <h3 className="font-semibold text-sm">Stuck, or not sure which guide fits?</h3>
              <p className="text-sm text-muted-foreground">Ask the built-in assistant in plain words and it will point you to the right one.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openAssistant()}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium hover-elevate shrink-0"
            data-testid="button-guides-assistant-footer"
          >
            <MessageCircle className="h-4 w-4" /> Ask the assistant
          </button>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground border-t pt-4">
        Headwaters helps you measure and report emissions and tracks deadlines for you. It is not
        legal advice or an assurance opinion. Confirm the rules and dates that apply to you with the
        relevant regulator.
      </p>
    </div>
  );
}

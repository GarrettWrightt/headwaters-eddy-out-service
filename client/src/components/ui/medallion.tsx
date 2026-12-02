import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A warm, hand-pressed holder for an icon. It replaces the flat rounded-square
 * "icon chip" that reads as a template. The shape is a gently irregular squircle,
 * the fill is a soft earth tint with a hairline ring, and a grid can rotate
 * through the tones so a row of them looks curated rather than machine-stamped.
 */
const TONES = {
  forest: "text-chart-1 bg-chart-1/12 ring-chart-1/25",
  ochre: "text-chart-2 bg-chart-2/14 ring-chart-2/30",
  clay: "text-chart-3 bg-chart-3/14 ring-chart-3/30",
  olive: "text-chart-4 bg-chart-4/14 ring-chart-4/30",
  slate: "text-chart-5 bg-chart-5/14 ring-chart-5/30",
  primary: "text-primary bg-primary/10 ring-primary/20",
} as const;

export type MedallionTone = keyof typeof TONES;

/** Rotating earth tones for grids; call with the item index. */
export const TONE_CYCLE: MedallionTone[] = ["forest", "ochre", "clay", "olive", "slate"];
export const toneForIndex = (i: number): MedallionTone => TONE_CYCLE[i % TONE_CYCLE.length];

// A hand-pressed squircle: all corners near 40%, nudged so no two match.
const BLOB = "42% 46% 43% 47% / 47% 43% 46% 42%";

export function Medallion({
  icon: Icon,
  tone = "primary",
  size = "md",
  className,
}: {
  icon: LucideIcon;
  tone?: MedallionTone;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const box = size === "lg" ? "h-12 w-12" : size === "sm" ? "h-8 w-8" : "h-10 w-10";
  const glyph = size === "lg" ? "h-6 w-6" : size === "sm" ? "h-4 w-4" : "h-5 w-5";
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center ring-1 shadow-soft", box, TONES[tone], className)}
      style={{ borderRadius: BLOB }}
    >
      <Icon className={glyph} strokeWidth={1.75} />
    </span>
  );
}

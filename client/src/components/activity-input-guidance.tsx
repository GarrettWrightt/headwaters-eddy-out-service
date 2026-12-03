import React from "react";
import type { GuidedQuestion } from "@/lib/guided-questions";
import type { EmissionFactor } from "@shared/schema";
import { activityDenominator, conversionExplanation } from "@shared/activity-units";

export function ActivityConversion({ quantity = 1, unit, factorUnit }: { quantity?: number; unit: string; factorUnit?: string }) {
  if (!unit || !factorUnit) return null;
  try {
    return <p className="text-xs text-muted-foreground" data-testid="activity-conversion">
      {conversionExplanation(Number.isFinite(quantity) ? quantity : 1, unit, factorUnit)}
    </p>;
  } catch (error) {
    return <p role="alert" className="text-xs text-destructive" data-testid="activity-unit-error">{(error as Error).message}</p>;
  }
}
export function ActivityInputGuidance({ question, scope, factor }: {
  question: GuidedQuestion; scope: number; factor?: EmissionFactor | null;
}) {
  return <div className="space-y-2">
    <p><strong>Where to find it:</strong> {question.whereToFind}</p>
    <p><strong>Where it goes:</strong> Saved as “{question.description}” under Scope {scope}, {question.scopeCategory.replace(/^cat(\d+)_/, "Category $1 — ").replace(/_/g, " ")}, in the selected project’s emission entries.</p>
    <p><strong>How it is used:</strong> Your {question.unit} quantity is converted to {factor ? activityDenominator(factor.unit) : question.unit} if needed, then multiplied by {factor ? "the published factor shown below" : "the clearly labeled guided-estimate factor"} to calculate kgCO2e. These emissions feed the project’s scope totals and reports.</p>
    <p><strong>Review or correct:</strong> Open this project’s entry table to inspect the calculation and source, edit the quantity/unit, or change its factor. Blank answers create no entry; guided answers are saved as estimates, not confirmed measured data. Spend-based answers are monetary estimates, not physical measurements.</p>
  </div>;
}

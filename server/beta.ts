import { PLAN_TIERS, type PlanTier } from "@shared/plan-tiers";

/** Tests exercise paid behavior unless explicitly opting into beta mode. */
export function isBetaMode(): boolean {
  return process.env.BETA_MODE === "true" ||
    (process.env.BETA_MODE !== "false" && process.env.NODE_ENV !== "test");
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function effectivePlanTier(stored?: string | null): PlanTier {
  if (isBetaMode()) return PLAN_TIERS.MAINSTREAM;
  return Object.values(PLAN_TIERS).includes(stored as PlanTier) ? stored as PlanTier : PLAN_TIERS.FREE;
}

// Emails always allowed into the beta, regardless of the BETA_ALLOWED_EMAILS
// environment variable. Keep this short; prefer BETA_ALLOWED_EMAILS for the
// rest so the list can change without a deploy.
const BUILT_IN_BETA_EMAILS = [
  "garrett@eddyoutsustainability.com",
  "ryan@timehaven.ai",
  "wright.garrett619@gmail.com",
];

/** Lower-cased beta allow-list: the built-in emails plus BETA_ALLOWED_EMAILS. */
export function betaAllowedEmails(): string[] {
  return [...BUILT_IN_BETA_EMAILS, ...(process.env.BETA_ALLOWED_EMAILS || "").split(",")]
    .map(value => value.trim().toLowerCase()).filter(Boolean);
}

export function isApprovedBetaEmail(email: string): boolean {
  return betaAllowedEmails().includes(email.trim().toLowerCase());
}

export function isDemoUsername(username: string): boolean {
  return ["demo", "demo-smb"].includes(username.trim().toLowerCase());
}

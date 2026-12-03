export const PLAN_TIERS = {
  FREE: "free",
  CONFLUENCE: "confluence",
  TRIBUTARY: "tributary",
  MAINSTREAM: "mainstream",
} as const;

export type PlanTier = (typeof PLAN_TIERS)[keyof typeof PLAN_TIERS];

export const PLAN_NAMES: Record<PlanTier, string> = {
  [PLAN_TIERS.FREE]: "Free",
  [PLAN_TIERS.CONFLUENCE]: "Confluence",
  [PLAN_TIERS.TRIBUTARY]: "Tributary",
  [PLAN_TIERS.MAINSTREAM]: "Mainstream",
};

export interface PlanLimitSet {
  maxTeamSeats: number;
  maxCustomFactors: number;
  maxClients: number;
  allowBranding: boolean;
}

export const PLAN_LIMITS: Record<PlanTier, PlanLimitSet> = {
  [PLAN_TIERS.FREE]: {
    maxTeamSeats: 2,
    maxCustomFactors: 0,
    maxClients: Infinity,
    allowBranding: false,
  },
  [PLAN_TIERS.CONFLUENCE]: {
    maxTeamSeats: 5,
    maxCustomFactors: 5,
    maxClients: Infinity,
    allowBranding: false,
  },
  [PLAN_TIERS.TRIBUTARY]: {
    maxTeamSeats: 10,
    maxCustomFactors: 25,
    maxClients: 5,
    allowBranding: false,
  },
  [PLAN_TIERS.MAINSTREAM]: {
    maxTeamSeats: Infinity,
    maxCustomFactors: Infinity,
    maxClients: Infinity,
    allowBranding: true,
  },
};

import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { requireAuth, requireEditor, requireAdmin, requireActiveSubscription, getOrgId } from "./middleware";
import { insertClientSchema, insertProjectSchema, insertEmissionEntrySchema, insertDocumentSchema, insertReductionTargetSchema, insertScope2InstrumentSchema, insertSupplierRequestSchema, type SupplierRequest, insertProjectShareSchema, type ProjectShare, insertReductionActionSchema, insertDataTaskSchema, dataTaskResponseSchema, type DataTask, scopeCategories, insertUserSchema, updateOrganizationBrandingSchema, createCustomEmissionFactorSchema, CURRENT_TERMS_VERSION } from "@shared/schema";
import { PLAN_TIERS, PLAN_NAMES, PLAN_LIMITS } from "@shared/plan-tiers";
import { getAssistantReply } from "./assistant";
import type { EmissionFactor, InsertEmissionEntry } from "@shared/schema";
import { boundaryDecisionSchema, boundaryReportLines, boundaryTargets } from "@shared/inventory-boundary";
import { REGULATIONS, regulationById, suggestDueDate, obligationUrgency, obligationStatuses } from "@shared/compliance";
import { runProjectVerification, verifyEntry } from "@shared/verification";
import { scoreInventory } from "@shared/data-quality";
import { compareInventories } from "@shared/yoy";
import { buildInbox } from "@shared/inbox";
import { buildUploadCalendar } from "@shared/calendar";
import { combineUncertainty } from "@shared/uncertainty";
import { CAT3_METHOD_PREFIX, planCat3 } from "@shared/cat3";
import { classifyIndustry, industryLabels, screenCategories, type Industry } from "@shared/scope3-screening";
import { rankBenchmark } from "@shared/benchmark-ranking";
import { generateDisclosurePdf } from "./disclosure-pdf";
import { generateChecklistPdf } from "./checklist-pdf";
import { assessAssurance } from "@shared/assurance";
import { generateAssurancePack, evidenceCsv, type EvidenceRow } from "./assurance-pack";
import { recommendFactors } from "@shared/factor-recommendation";
import { upgradePaths } from "@shared/upgrade-paths";
import { BUILTIN_TEMPLATES, templatePayloadSchema, type TemplatePayload } from "@shared/templates";
import { reminderDue, reminderSchedule } from "@shared/reminders";
import { buildMacc, costPerTonne, suggestActions, targetGap } from "@shared/macc";
import { assessRecalculation, isBaseYearInventory, snapshotOf } from "@shared/recalculation";
import { benchmarkRows, portfolioTotals, type PortfolioRow } from "@shared/portfolio";
import { allocateSupplierEmissions, supplierResponseSchema, normalizeSupplierName, normalizeDomain } from "@shared/supplier-data";
import { assessInstrument, buildDisclosures, consolidationApproaches, disclosuresToCsv, summarizeInventory } from "@shared/disclosure";
import { z } from "zod";
import passport from "passport";
import { hashPassword } from "./auth";
import { generateGHGReport } from "./ghg-report-generator";
import {
  calculateWithEmissionFactor,
  calculateDirectCo2e,
  calculateWithCustomFactor,
  applyPercentageSplit,
  type EmissionCalculationResult,
} from "./calculations";
import {
  buildTelemetryImportPlan,
  groupTelemetryPlanByLocation,
  type TelemetryFeedRow,
  type PriorReading,
} from "@shared/telemetry-import";
import multer from "multer";
import { parsePDF } from "./pdf-parse-compat";
import { analyzePDFBuffer, analyzePDFText } from "./pdf-analyzer";
import { isAiConfigured } from "./ai-client";
import { bestFactorForLocation, describeLocation, legacyMatchType, normalizeProjectLocation, type ProjectLocation } from "@shared/locations";
import { randomBytes, timingSafeEqual } from "crypto";
import { sendVerificationEmail, sendPasswordResetEmail, sendVerificationStatusEmail, sendReportGeneratedEmail, sendInvitationEmail, sendSupplierRequestEmail, sendDataTaskEmail, sendPortalInviteEmail } from "./email";
import { getUncachableStripeClient, getStripePublishableKey } from "./stripeClient";
import { db } from "./db";
import { sql } from "drizzle-orm";
import { betaAllowedEmails, effectivePlanTier, isApprovedBetaEmail, isBetaMode, isDemoUsername, isProduction } from "./beta";
import { createRateLimiter, protectBrowserWrites } from "./request-protection";
import { activityUnitsCompatible, convertActivity, isUSCountry } from "@shared/activity-units";
import { registerLogoRoutes } from "./logo-routes";
import { isLegacyLogo, logoStorage, LogoError } from "./logo-storage";
import { registerFeedbackRoutes } from "./feedback";
import { historicalReportFactor, resolveAppliedFactor, describeHistoricalBasis } from "@shared/applied-factor";

// --- Billing types (used by /api/billing/* endpoints) ---
interface BillingPrice {
  id: string;
  unit_amount: number | null;
  currency: string | null;
  recurring: { interval?: "month" | "year" | "week" | "day"; interval_count?: number } | null;
}

interface BillingPlan {
  id: string;
  name: string;
  description: string | null;
  metadata: Record<string, unknown> | null;
  prices: BillingPrice[];
}

// --- In-memory cache for /api/billing/plans ---
const PLANS_CACHE_TTL_MS = parseInt(process.env.PLANS_CACHE_TTL_MS ?? "", 10) || 5 * 60 * 1000; // default 5 min
let plansCacheData: BillingPlan[] | null = null;
let plansCacheTimestamp = 0;

/** Reset the plans cache — intended for tests and admin tooling. */
export function resetPlansCache() {
  plansCacheData = null;
  plansCacheTimestamp = 0;
}

interface SubscriptionRow {
  id: string;
  status: string;
  current_period_end: number | null;
  cancel_at_period_end: boolean | null;
  [key: string]: unknown;
}

// Build a trusted base URL for Stripe redirects. Prefer the configured APP_URL over request-derived headers (which can be spoofed via Host header
// in proxied environments). Falls back to req-derived URL only if no domain is set.
function getTrustedBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) {
    const url = new URL(configured);
    if (isProduction() && url.protocol !== "https:") throw new Error("APP_URL must use HTTPS in production");
    return url.origin;
  }
  if (isProduction()) throw new Error("APP_URL must be configured before sending production email");
  const publicUrl = process.env.PUBLIC_URL?.trim();
  if (publicUrl) {
    return publicUrl.replace(/\/+$/, "");
  }
  // Local/dev fallback only
  return `${req.protocol}://${req.get("host")}`;
}

/** Format a ZodError into a structured response with per-field details. */
function formatZodError(err: z.ZodError) {
  const fields: Record<string, string> = {};
  for (const issue of err.errors) {
    const path = issue.path.join(".");
    if (path && !fields[path]) fields[path] = issue.message;
  }
  const message = err.errors.map(e => {
    const path = e.path.join(".");
    return path ? `${path}: ${e.message}` : e.message;
  }).join(", ");
  return { error: "validation_error", message, fields };
}

/**
 * Preprocess helper: coerce empty string / null to undefined, then coerce to number.
 * Ensures optional numeric fields are either a valid finite number or absent.
 */
const optNum = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
  z.number().finite("Must be a valid number").optional(),
);
const optNumRange = (min: number, max: number) => z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
  z.number().finite().min(min).max(max).optional(),
);

/** Schema for creating a new emission entry. */
const createEmissionEntryBodySchema = z.object({
  projectId: z.string().min(1, "Project ID is required"),
  scope: z.coerce.number().int().min(1).max(3, "Scope must be 1, 2, or 3"),
  description: z.string().min(1, "Description is required"),
  scopeCategory: z.string().optional(),
  activityData: optNum,
  activityUnit: z.string().optional(),
  emissionFactorId: z.string().optional().nullable(),
  directCo2e: optNum,
  directCo2eUnit: z.string().optional(),
  customEmissionFactor: optNum,
  customFactorSource: z.string().optional(),
  percentageSplit: optNumRange(0, 100),
  splitNotes: z.string().optional(),
  cost: optNum,
  costCurrency: z.string().optional(),
  dataQuality: z.string().optional(),
  evidenceReference: z.string().optional(),
  notes: z.string().optional(),
  // ± percent at 95% confidence; blank means "use the default for the data quality".
  uncertaintyPct: optNumRange(0, 500),
  verificationStatus: z.string().optional(),
  gwpSource: z.string().optional(),
  periodStart: z.string().optional(),
  periodEnd: z.string().optional(),
  totalCo2e: optNum,
});

/** Schema for patching an emission entry's factor. */
const patchEmissionEntryBodySchema = z.object({
  description: z.string().trim().min(1, "Enter a description").max(500).optional(),
  activityData: optNum,
  activityUnit: z.string().min(1).optional(),
  emissionFactorId: z.string().optional().nullable(),
  customEmissionFactor: optNum,
  customFactorSource: z.string().optional().nullable(),
  verificationStatus: z.string().optional(),
  uncertaintyPct: z.preprocess((v) => (v === "" ? null : v), z.number().finite().min(0).max(500).nullable().optional()),
});

// Simple in-memory rate limiter for sensitive auth endpoints
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateLimitStore.get(key);
  if (!entry || now > entry.resetAt) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count++;
  return true;
}

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === "application/pdf") {
      cb(null, true);
    } else {
      cb(new Error("Invalid file type. Please upload a PDF document."));
    }
  },
});

/** Extracts a single string from an Express route param (which may be string | string[] in @types/express v5). */
function p(param: string | string[]): string {
  return Array.isArray(param) ? param[0] : param;
}

async function assertProjectOwnership(projectId: string | null | undefined, orgId: string): Promise<boolean> {
  if (!projectId || !orgId) return false;
  const project = await storage.getProject(projectId, orgId);
  return !!project;
}

const LOCKED_MESSAGE = "This inventory is signed off and locked. An admin can reopen it (with a reason) to make changes.";
async function isProjectLocked(projectId: string, orgId: string): Promise<boolean> {
  const project = await storage.getProject(projectId, orgId);
  return Boolean(project?.lockedAt);
}

async function notifyVerificationStatusChange(
  orgId: string,
  entry: { description: string; projectId: string },
  previousStatus: string,
  newStatus: string,
  appUrl: string
) {
  try {
    const project = await storage.getProject(entry.projectId, orgId);
    if (!project) return;
    const orgMembers = await storage.getOrgMembers(orgId);
    const admins = orgMembers.filter(m => m.role === "admin");
    for (const admin of admins) {
      const prefs = admin.notificationPreferences ?? { verificationStatusChange: true, reportGenerated: true };
      if (prefs.verificationStatusChange) {
        await sendVerificationStatusEmail(admin.email || admin.username, {
          entryDescription: entry.description,
          previousStatus,
          newStatus,
          projectName: project.name,
          projectId: project.id,
          appUrl,
        });
      }
    }
  } catch (emailErr) {
    console.error("[Notify] Failed to send verification status email:", emailErr);
  }
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  app.use("/api", protectBrowserWrites);
  // Client portal users are confined to their portal: every other API is denied by default,
  // including endpoints added later.
  app.use("/api", (req, res, next) => {
    if ((req.user as any)?.role !== "client") return next();
    const path = req.originalUrl.split("?")[0];
    if (/^\/api\/(auth|portal|public)(\/|$)/.test(path) || path === "/api/app-config" || path === "/api/health") return next();
    res.status(403).json({ message: "Client portal accounts can only use the portal." });
  });
  // Test factories have their own test coverage; avoid throttling unrelated suites.
  if (process.env.NODE_ENV !== "test") {
    app.use(["/api/auth/login", "/api/auth/register", "/api/auth/reset-password"],
      createRateLimiter(20, 15 * 60 * 1000));
    const writeLimit = createRateLimiter(120, 60 * 1000);
    app.use("/api", (req, res, next) => {
      if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) return writeLimit(req, res, next);
      next();
    });
  }

  app.get("/api/app-config", (_req, res) => {
    res.json({ betaMode: isBetaMode(), registrationRestricted: isBetaMode() && isProduction(), previewMode: !isProduction() });
  });
  registerFeedbackRoutes(app);
  app.use("/api", (req, res, next) => {
    // Invitation/approved-address possession must be proven before customer data
    // is accessible. Verification and recovery routes remain reachable.
    if (isBetaMode() && isProduction() && req.isAuthenticated() &&
        !(req.user as any).emailVerified &&
        !req.path.startsWith("/auth/") &&
        !["/app-config", "/health", "/billing/subscription"].includes(req.path)) {
      return res.status(403).json({ message: "Please verify your email address before accessing the beta.", code: "EMAIL_VERIFICATION_REQUIRED" });
    }
    next();
  });
  app.use("/api/billing", (req, res, next) => {
    if (isBetaMode() && req.method === "POST") {
      return res.status(409).json({ message: "The beta is free. Checkout and billing changes are disabled.", code: "FREE_BETA" });
    }
    next();
  });

  // --- Health Check ---
  app.get("/api/health", (_req, res) => {
    // Lists remaining setup steps without revealing any values.
    const emailReady = Boolean(process.env.SENDGRID_API_KEY || (process.env.SMTP_USER && process.env.SMTP_PASS));
    const allowListed = betaAllowedEmails().length;
    const todo: string[] = [];
    if (isProduction() && !emailReady) todo.push("Add SMTP_USER and SMTP_PASS (or SENDGRID_API_KEY) so sign-up verification emails can be sent.");
    if (isProduction() && !allowListed) todo.push("Add BETA_ALLOWED_EMAILS with the email addresses allowed to sign up.");
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      setup: { emailDelivery: emailReady, allowedSignupEmails: allowListed, appUrl: process.env.APP_URL || null, todo },
    });
  });

  function serializeUser(user: any) {
    return {
      id: user.id,
      username: user.username,
      email: user.email ?? undefined,
      userType: user.userType ?? "consultant",
      companyName: user.companyName,
      companyClientId: user.companyClientId,
      portalClientId: user.portalClientId ?? null,
      organizationId: user.organizationId,
      role: user.role ?? "admin",
      emailVerified: user.emailVerified ?? false,
      notificationPreferences: user.notificationPreferences ?? { verificationStatusChange: true, reportGenerated: true },
      onboardingReportDoneAt: user.onboardingReportDoneAt ?? null,
      onboardingDismissedAt: user.onboardingDismissedAt ?? null,
      hasSeenWelcome: user.hasSeenWelcome ?? false,
      termsAcceptedAt: user.termsAcceptedAt ?? null,
      termsVersion: user.termsVersion ?? null,
    };
  }

  function getAppUrl(req: Request) {
    return getTrustedBaseUrl(req);
  }

  // --- Auth ---
  app.get("/api/auth/me", (req, res) => {
    if (req.isAuthenticated()) {
      res.json(serializeUser(req.user));
    } else {
      res.status(401).json({ message: "Not authenticated" });
    }
  });

  // --- Notification Preferences ---
  app.get("/api/settings/notifications", requireAuth, async (req, res) => {
    const currentUser = req.user as any;
    const user = await storage.getUser(currentUser.id);
    if (!user) return res.status(404).json({ message: "User not found" });
    const prefs = user.notificationPreferences ?? { verificationStatusChange: true, reportGenerated: true };
    res.json(prefs);
  });

  app.patch("/api/settings/notifications", requireAuth, async (req, res) => {
    const currentUser = req.user as any;
    const { verificationStatusChange, reportGenerated } = req.body;
    if (typeof verificationStatusChange !== "boolean" || typeof reportGenerated !== "boolean") {
      return res.status(400).json({ message: "Invalid preferences. Each field must be a boolean." });
    }
    const updated = await storage.updateUser(currentUser.id, {
      notificationPreferences: { verificationStatusChange, reportGenerated },
    });
    (req.user as any).notificationPreferences = updated.notificationPreferences;
    res.json(updated.notificationPreferences ?? { verificationStatusChange: true, reportGenerated: true });
  });

  app.post("/api/auth/register", async (req, res) => {
    try {
      const inviteToken = req.body.inviteToken as string | undefined;
      if (req.body.agreedToTerms !== true) {
        return res.status(400).json({ message: "You must agree to the Terms of Service to register" });
      }
      const parsed = insertUserSchema.parse(req.body);
      if (isProduction() && isDemoUsername(parsed.username)) {
        return res.status(400).json({ message: "This username is reserved." });
      }
      const email = parsed.email?.trim().toLowerCase();
      if (isBetaMode() && isProduction()) {
        if (!email || parsed.password.length < 8) {
          return res.status(400).json({ message: "A valid email and a password of at least 8 characters are required." });
        }
        if (!inviteToken && !isApprovedBetaEmail(email)) {
          return res.status(403).json({ message: "The closed beta is invitation-only. Please use your approved email address.", code: "BETA_INVITE_REQUIRED" });
        }
      }
      const existing = await storage.getUserByUsername(parsed.username);
      if (existing) return res.status(400).json({ message: "Username already taken" });
      const hashed = await hashPassword(parsed.password);

      let organizationId: string;
      let role: "admin" | "editor" | "viewer" | "client" = "admin";
      let portalClientId: string | null = null;

      if (inviteToken) {
        // Joining via invitation
        const invitation = await storage.getInvitationByToken(inviteToken);
        if (!invitation) return res.status(400).json({ message: "Invalid or expired invitation" });
        if (invitation.acceptedAt) return res.status(400).json({ message: "Invitation already used" });
        if (new Date() > invitation.expiresAt) return res.status(400).json({ message: "Invitation has expired" });
        if (isBetaMode() && isProduction() && email !== invitation.email.trim().toLowerCase()) {
          return res.status(403).json({ message: "Please register with the email address on your invitation." });
        }

        // Re-check seat cap at acceptance time — the org may have been full when this invite is redeemed.
        // Client portal users never take a seat.
        if (invitation.role !== "client") {
        const acceptOrg = await storage.getOrganization(invitation.organizationId);
        const acceptPlanTier = effectivePlanTier(acceptOrg?.planTier);
        const acceptLimits = PLAN_LIMITS[acceptPlanTier] ?? PLAN_LIMITS[PLAN_TIERS.FREE];
        const acceptMembers = await storage.getOrgMembers(invitation.organizationId);
        if (acceptMembers.length >= acceptLimits.maxTeamSeats) {
          return res.status(403).json({
            message: `This organization's ${PLAN_NAMES[acceptPlanTier]} plan has reached its team seat limit. Please ask the organization admin to upgrade before you can join.`,
          });
        }

        }
        organizationId = invitation.organizationId;
        role = (invitation.role as "admin" | "editor" | "viewer") ?? "viewer";
        if (invitation.role === "client") {
          if (!invitation.clientId) return res.status(400).json({ message: "Invalid invitation" });
          portalClientId = invitation.clientId;
        }
      } else {
        // Creating a new organization
        const orgName = parsed.companyName || `${parsed.username}'s Organization`;
        const org = await storage.createOrganization({ name: orgName });
        organizationId = org.id;
        role = "admin";
      }

      const verificationToken = randomBytes(32).toString("hex");
      // The closed beta is gated by an email allow-list and has no outbound email,
      // so confirming an address by clicking a link is impossible. Treat allow-listed
      // beta sign-ups as already verified; otherwise the production verification gate
      // (see the /api middleware above) would 403 every data route for a new tester
      // with no way to clear it. Outside the beta, users verify by email as normal.
      const autoVerify = isBetaMode();

      let user = await storage.createUser({
        username: parsed.username,
        email,
        password: hashed,
        userType: (portalClientId ? "client" : parsed.userType ?? "consultant") as any,
        companyName: parsed.companyName,
        organizationId,
        role,
        portalClientId,
        verificationToken,
        emailVerified: autoVerify,
        termsAcceptedAt: new Date(),
        termsVersion: CURRENT_TERMS_VERSION,
      } as any);

      if (inviteToken) {
        await storage.acceptInvitation(inviteToken, user.id);
      }

      // For business users, auto-create their company as a client
      if (parsed.userType === "business" && parsed.companyName && !inviteToken && !portalClientId) {
        const companyClient = await storage.createClient({
          name: parsed.companyName,
          organizationId,
          industry: "General",
          notes: "Auto-created company for business account",
        });
        user = await storage.updateUser(user.id, { companyClientId: companyClient.id });
      }

      // Send a verification email so the user can confirm ownership. Skipped in the
      // beta, where sign-ups are auto-verified and no email transport is configured.
      if (!autoVerify) {
        try {
          await sendVerificationEmail(email || parsed.username, verificationToken, getAppUrl(req));
        } catch (emailErr) {
          console.error("[Register] Failed to send verification email:", emailErr);
        }
      }

      req.login(user, (err) => {
        if (err) return res.status(500).json({ message: "Login after register failed" });
        res.status(201).json(serializeUser(user));
      });
    } catch (err: any) {
      if (err instanceof z.ZodError) return res.status(400).json(formatZodError(err));
      res.status(400).json({ message: err.message });
    }
  });

  app.post("/api/auth/login", (req, res, next) => {
    if (isProduction() && isDemoUsername(String(req.body.username || ""))) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    passport.authenticate("local", (err: any, user: any, info: any) => {
      if (err) return next(err);
      if (!user) return res.status(401).json({ message: info?.message || "Invalid credentials" });
      req.login(user, (loginErr) => {
        if (loginErr) return next(loginErr);
        res.json(serializeUser(user));
      });
    })(req, res, next);
  });

  app.post("/api/auth/logout", (req, res) => {
    req.logout(() => {
      res.json({ message: "Logged out" });
    });
  });

  app.post("/api/auth/dismiss-welcome", async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ message: "Not authenticated" });
    try {
      const user = await storage.updateUser((req.user as any).id, { hasSeenWelcome: true });
      res.json(serializeUser(user));
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/auth/demo", async (req, res, next) => {
    if (process.env.NODE_ENV === "production") {
      return res.status(404).json({ message: "Not found" });
    }
    const user = await storage.getUserByUsername("demo");
    if (!user) return res.status(503).json({ message: "Demo account not yet ready" });
    req.login(user, (err) => {
      if (err) return next(err);
      res.json(serializeUser(user));
    });
  });

  app.post("/api/auth/demo-smb", async (req, res, next) => {
    if (process.env.NODE_ENV === "production") {
      return res.status(404).json({ message: "Not found" });
    }
    const user = await storage.getUserByUsername("demo-smb");
    if (!user) return res.status(503).json({ message: "SMB demo account not yet ready" });
    req.login(user, (err) => {
      if (err) return next(err);
      res.json(serializeUser(user));
    });
  });

  // --- Email Verification ---
  app.get("/api/auth/verify-email", async (req, res) => {
    const token = req.query.token as string;
    if (!token) return res.status(400).json({ message: "Token is required" });
    const user = await storage.getUserByVerificationToken(token);
    if (!user) return res.status(400).json({ message: "Invalid or expired verification token" });
    if (user.emailVerified) return res.json({ message: "Email already verified" });
    await storage.updateUser(user.id, { emailVerified: true, verificationToken: null });
    // Refresh session if this is the current user
    if (req.isAuthenticated() && (req.user as any).id === user.id) {
      (req.user as any).emailVerified = true;
    }
    res.json({ message: "Email verified successfully" });
  });

  // --- Onboarding state ---
  async function markReportDoneForUser(userId: string) {
    const user = await storage.getUser(userId);
    if (user && !user.onboardingReportDoneAt) {
      await storage.updateUser(userId, { onboardingReportDoneAt: new Date() });
    }
  }

  app.post("/api/auth/onboarding/report-done", requireAuth, async (req, res) => {
    const currentUser = req.user as any;
    await markReportDoneForUser(currentUser.id);
    const updated = await storage.getUser(currentUser.id);
    if (!updated) return res.status(404).json({ message: "User not found" });
    if (req.user) (req.user as any).onboardingReportDoneAt = updated.onboardingReportDoneAt;
    res.json(serializeUser(updated));
  });

  app.patch("/api/auth/accept-terms", requireAuth, async (req, res) => {
    const currentUser = req.user as any;
    try {
      const updated = await storage.updateUser(currentUser.id, {
        termsVersion: CURRENT_TERMS_VERSION,
        termsAcceptedAt: new Date(),
      });
      if (req.user) {
        (req.user as any).termsVersion = updated.termsVersion;
        (req.user as any).termsAcceptedAt = updated.termsAcceptedAt;
      }
      res.json(serializeUser(updated));
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/auth/onboarding/dismiss", requireAuth, async (req, res) => {
    const currentUser = req.user as any;
    const updated = await storage.updateUser(currentUser.id, { onboardingDismissedAt: new Date() });
    if (req.user) (req.user as any).onboardingDismissedAt = updated.onboardingDismissedAt;
    res.json(serializeUser(updated));
  });

  app.post("/api/auth/resend-verification", requireAuth, async (req, res) => {
    const currentUser = req.user as any;
    if (!checkRateLimit(`resend:${currentUser.id}`, 3, 10 * 60 * 1000)) {
      return res.status(429).json({ message: "Too many requests. Please wait before requesting another verification email." });
    }
    if (currentUser.emailVerified) {
      return res.status(400).json({ message: "Email is already verified" });
    }
    const user = await storage.getUser(currentUser.id);
    if (!user) return res.status(404).json({ message: "User not found" });
    let token = user.verificationToken;
    if (!token) {
      token = randomBytes(32).toString("hex");
      await storage.updateUser(user.id, { verificationToken: token });
    }
    try {
      await sendVerificationEmail(user.email || user.username, token, getAppUrl(req));
    } catch (err) {
      console.error("[Resend verification] Failed:", err);
      return res.status(500).json({ message: "Failed to send verification email" });
    }
    res.json({ message: "Verification email sent" });
  });

  // --- Password Reset ---
  app.post("/api/auth/forgot-password", async (req, res) => {
    const ip = req.ip || "unknown";
    if (!checkRateLimit(`forgot:${ip}`, 5, 15 * 60 * 1000)) {
      return res.status(429).json({ message: "Too many requests. Please wait a few minutes and try again." });
    }
    const { username } = req.body;
    if (!username) return res.status(400).json({ message: "Username is required" });
    const user = await storage.getUserByUsername(username);
    // Always respond with success to prevent user enumeration
    if (!user) return res.json({ message: "If that account exists, a reset link has been sent" });
    // Delete any existing tokens for this user
    await storage.deletePasswordResetTokensByUser(user.id);
    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await storage.createPasswordResetToken(user.id, token, expiresAt);
    try {
      await sendPasswordResetEmail(user.email || user.username, token, getAppUrl(req));
    } catch (err) {
      console.error("[Forgot password] Failed to send reset email:", err);
    }
    res.json({ message: "If that account exists, a reset link has been sent" });
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    const { token, password } = req.body;
    if (!token || !password) return res.status(400).json({ message: "Token and password are required" });
    if (password.length < 8) return res.status(400).json({ message: "Password must be at least 8 characters" });
    const resetToken = await storage.getPasswordResetToken(token);
    if (!resetToken) return res.status(400).json({ message: "Invalid or expired reset token" });
    if (new Date() > resetToken.expiresAt) {
      await storage.deletePasswordResetToken(token);
      return res.status(400).json({ message: "Reset link has expired. Please request a new one." });
    }
    const hashed = await hashPassword(password);
    await storage.updateUserPassword(resetToken.userId, hashed);
    await storage.deletePasswordResetToken(token);
    res.json({ message: "Password reset successfully. You can now log in." });
  });

  // --- Team Management ---
  app.get("/api/team/members", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });
    const members = await storage.getOrgMembers(orgId);
    res.json(members.map(m => ({ id: m.id, username: m.username, role: m.role, userType: m.userType })));
  });

  app.get("/api/team/invitations", requireAuth, requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });
    const invites = await storage.getOrgInvitations(orgId);
    res.json(invites.filter(i => !i.acceptedAt && new Date() < i.expiresAt));
  });

  const inviteBodySchema = z.object({
    email: z.string().email("Must be a valid email address"),
    role: z.enum(["admin", "editor", "viewer"]).default("editor"),
  });

  app.post("/api/team/invite", requireAuth, requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });

    // Enforce per-plan team seat limit before accepting the invite.
    // Count current members PLUS all pending (unaccepted, unexpired) invitations so
    // admins cannot over-invite and exceed the cap via deferred acceptances.
    const inviteOrg = await storage.getOrganization(orgId);
    const invitePlanTier = effectivePlanTier(inviteOrg?.planTier);
    const inviteLimits = PLAN_LIMITS[invitePlanTier] ?? PLAN_LIMITS[PLAN_TIERS.FREE];
    const [currentMembers, existingInvites] = await Promise.all([
      storage.getOrgMembers(orgId),
      storage.getOrgInvitations(orgId),
    ]);
    const pendingCount = existingInvites.filter(i => !i.acceptedAt && new Date() < i.expiresAt).length;
    const occupiedSeats = currentMembers.length + pendingCount;
    if (occupiedSeats >= inviteLimits.maxTeamSeats) {
      return res.status(403).json({
        message: `Your ${PLAN_NAMES[invitePlanTier]} plan allows up to ${inviteLimits.maxTeamSeats} team member${inviteLimits.maxTeamSeats === 1 ? "" : "s"}. Upgrade your plan to invite more team members.`,
      });
    }

    let email: string, role: string;
    try {
      const parsed = inviteBodySchema.parse(req.body);
      email = parsed.email;
      role = parsed.role;
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json(formatZodError(err));
      return res.status(400).json({ message: "Invalid request" });
    }
    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    const invitation = await storage.createInvitation({
      organizationId: orgId,
      email,
      role: role || "editor",
      token,
      invitedBy: (req.user as any).id,
      expiresAt,
    });
    const org = await storage.getOrganization(orgId);
    const inviteUrl = `${req.protocol}://${req.get("host")}/register?invite=${token}`;
    const orgName = org?.name || "your organization";
    let emailSent = false;
    try {
      emailSent = await sendInvitationEmail(email, orgName, inviteUrl);
    } catch (err) {
      console.error("[Invite] Email send failed, falling back to link-only:", err);
    }
    res.status(201).json({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      token: invitation.token,
      inviteUrl,
      orgName,
      expiresAt: invitation.expiresAt,
      emailSent,
    });
  });

  app.patch("/api/team/members/:userId", requireAuth, requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });
    const currentUser = req.user as any;
    if (currentUser.id === p(req.params.userId)) return res.status(403).json({ message: "Cannot change your own role" });
    const { role } = req.body;
    const validRoles = ["admin", "editor", "viewer"];
    if (!validRoles.includes(role)) return res.status(400).json({ message: "Invalid role" });
    const members = await storage.getOrgMembers(orgId);
    const member = members.find(m => m.id === p(req.params.userId));
    if (!member) return res.status(404).json({ message: "Member not found" });
    // Prevent demoting the last admin
    if (member.role === "admin" && role !== "admin") {
      const adminCount = members.filter(m => m.role === "admin").length;
      if (adminCount <= 1) return res.status(400).json({ message: "You must have at least one admin in the organization" });
    }
    const updated = await storage.updateOrgMemberRole(orgId, p(req.params.userId), role);
    await storage.createAuditLog({
      organizationId: orgId,
      action: "role_changed",
      entityType: "user",
      entityId: updated.id,
      previousValue: { role: member.role },
      newValue: { role: updated.role },
      userId: currentUser.id,
      ipAddress: req.ip,
      notes: `Changed role for ${updated.username} from ${member.role} to ${updated.role}`,
    });
    res.json({ id: updated.id, username: updated.username, role: updated.role });
  });

  app.delete("/api/team/members/:userId", requireAuth, requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });
    const currentUser = req.user as any;
    if (currentUser.id === p(req.params.userId)) return res.status(400).json({ message: "Cannot remove yourself" });
    const members = await storage.getOrgMembers(orgId);
    const member = members.find(m => m.id === p(req.params.userId));
    if (!member) return res.status(404).json({ message: "Member not found" });
    await storage.removeOrgMember(p(req.params.userId), orgId);
    res.status(204).send();
  });

  app.delete("/api/team/invitations/:id", requireAuth, requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });
    const invitations = await storage.getOrgInvitations(orgId);
    const inv = invitations.find(i => i.id === p(req.params.id));
    if (!inv) return res.status(404).json({ message: "Invitation not found" });
    await storage.deleteInvitation(p(req.params.id));
    res.status(204).send();
  });

  app.get("/api/team/org", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });
    const org = await storage.getOrganization(orgId);
    res.json(org);
  });

  // --- Organization Branding ---
  registerLogoRoutes(app);
  app.get("/api/organizations/branding", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });
    const org = await storage.getOrganization(orgId);
    if (!org) return res.status(404).json({ message: "Organization not found" });
    let logoWarning: string | undefined;
    const logoNeedsMigration = !!org.logoUrl && isLegacyLogo(org.logoUrl);
    if (logoNeedsMigration) {
      logoWarning = "This logo is stored locally. Move it to safe storage before republishing.";
      try { await logoStorage.read(orgId, org.logoUrl!); }
      catch (error) { logoWarning = error instanceof Error ? error.message : "Existing logo unavailable. Upload it again."; }
    }
    res.json({ firmName: org.firmName, reportPreparer: org.reportPreparer, logoUrl: org.logoUrl, name: org.name, brandColor: org.brandColor, whiteLabel: org.whiteLabel, contributeBenchmarks: org.contributeBenchmarks, logoNeedsMigration, logoWarning });
  });

  app.patch("/api/organizations/branding", requireAuth, requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });

    // Gate branding mutations behind allowBranding plan limit.
    const brandingOrg = await storage.getOrganization(orgId);
    const patchBrandingTier = effectivePlanTier(brandingOrg?.planTier);
    const patchBrandingLimits = PLAN_LIMITS[patchBrandingTier] ?? PLAN_LIMITS[PLAN_TIERS.FREE];
    if (!patchBrandingLimits.allowBranding) {
      return res.status(403).json({
        message: `Branding customization is not available on your ${PLAN_NAMES[patchBrandingTier]} plan. Upgrade to ${PLAN_NAMES[PLAN_TIERS.MAINSTREAM]} to enable white-label branding.`,
      });
    }

    try {
      const parsed = updateOrganizationBrandingSchema.parse(req.body);
      const updated = await storage.updateOrganization(orgId, parsed);
      res.json({ firmName: updated.firmName, reportPreparer: updated.reportPreparer, logoUrl: updated.logoUrl, name: updated.name, brandColor: updated.brandColor, whiteLabel: updated.whiteLabel, contributeBenchmarks: updated.contributeBenchmarks });
    } catch (err: any) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors.map(e => e.message).join(", ") });
      res.status(400).json({ message: err.message });
    }
  });

  // --- Project Report Settings ---
  app.patch("/api/projects/:id/boundary", requireAuth, requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const parsed = boundaryDecisionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => i.message).join(", ") });
    const { target, status, reason } = parsed.data;
    const updated = await storage.setBoundaryDecision(p(req.params.id), orgId, target, {
      status, reason, updatedBy: (req.user as any).id, updatedAt: new Date().toISOString(),
    }, req.ip);
    if (!updated) return res.status(404).json({ message: "Project not found" });
    res.json(updated);
  });

  // Persist the Data Collector's answers as the inventory boundary, so the
  // collection plan the person built flows into every later step: the boundary
  // page shows it, and the guided entry only asks for what is applicable. One
  // request writes all the decisions. Existing decisions are left alone (manual
  // edits win) unless overwrite is set.
  const collectionPlanSchema = z.object({
    hasGasHeating: z.boolean().optional(),
    hasVehicles: z.boolean().optional(),
    hasRefrigeration: z.boolean().optional(),
    hasElectricity: z.boolean().optional(),
    hasDistrictHeat: z.boolean().optional(),
    scope3: z.record(z.boolean()).optional(),
    overwrite: z.boolean().optional(),
  }).strict();
  app.post("/api/projects/:id/collection-plan", requireAuth, requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const parsed = collectionPlanSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues.map(i => i.message).join(", ") });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(404).json({ message: "Project not found" });
    if (project.lockedAt) return res.status(409).json({ message: LOCKED_MESSAGE });
    const prof = parsed.data;
    const s3 = prof.scope3 ?? {};
    // Map the plan's plain-language answers to the specific boundary categories
    // each one turns on. Anything not named here is left off.
    const chosen: Record<string, boolean> = {
      "category:1:stationary_combustion": !!prof.hasGasHeating,
      "category:1:mobile_combustion": !!prof.hasVehicles,
      "category:1:fugitive_emissions": !!prof.hasRefrigeration,
      "category:2:purchased_electricity": !!prof.hasElectricity,
      "category:2:purchased_heat_steam": !!prof.hasDistrictHeat,
      ...Object.fromEntries(Object.entries(s3).map(([k, v]) => [`category:3:${k}`, !!v])),
    };
    // Write an explicit decision for EVERY category in every scope: applicable
    // if the plan chose it, not relevant if it didn't. Nothing is left to
    // inherit "applicable" from its scope — not choosing a category means it's
    // out of the boundary, not quietly in it.
    const want: Array<{ target: string; applicable: boolean }> = [];
    for (const sc of [1, 2, 3] as const) {
      let anyInScope = false;
      for (const c of scopeCategories[sc]) {
        const target = `category:${sc}:${c.key}`;
        const applicable = chosen[target] ?? false;
        if (applicable) anyInScope = true;
        want.push({ target, applicable });
      }
      want.push({ target: `scope:${sc}`, applicable: anyInScope });
    }
    const existing = project.inventoryBoundary ?? {};
    const userId = (req.user as any)?.id;
    const now = new Date().toISOString();
    let written = 0;
    for (const d of want) {
      if (!boundaryTargets.some(t => t.key === d.target)) continue; // ignore unknown categories
      if (existing[d.target] && !prof.overwrite) continue; // don't clobber manual edits
      await storage.setBoundaryDecision(project.id, orgId, d.target, {
        status: d.applicable ? "applicable" : "not_relevant",
        reason: "From your data collection plan",
        updatedBy: userId, updatedAt: now,
      }, req.ip);
      written++;
    }
    if (written > 0) {
      await storage.createAuditLog({
        organizationId: orgId, projectId: project.id, action: "collection_plan", entityType: "project",
        entityId: project.id, userId, newValue: { written }, notes: `Saved a data collection plan: ${written} boundary decisions`,
      });
    }
    const refreshed = await storage.getProject(project.id, orgId);
    res.json({ written, boundary: refreshed?.inventoryBoundary ?? {} });
  });

  app.patch("/api/projects/:id/report-settings", requireAuth, requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    if (project.lockedAt) return res.status(409).json({ message: LOCKED_MESSAGE });
    const schema = z.object({
      reportTitle: z.string().optional(),
      preparerName: z.string().optional(),
    });
    try {
      const parsed = schema.parse(req.body);
      const updated = await storage.updateProject(p(req.params.id), parsed, orgId);
      res.json(updated);
    } catch (err: any) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors.map(e => e.message).join(", ") });
      res.status(400).json({ message: err.message });
    }
  });

  // Validate invite token (public)
  app.get("/api/team/invite/:token", async (req, res) => {
    const inv = await storage.getInvitationByToken(p(req.params.token));
    if (!inv) return res.status(404).json({ message: "Invitation not found" });
    if (inv.acceptedAt) return res.status(400).json({ message: "Invitation already used" });
    if (new Date() > inv.expiresAt) return res.status(400).json({ message: "Invitation has expired" });
    const org = await storage.getOrganization(inv.organizationId);
    res.json({ email: inv.email, role: inv.role, orgName: org?.name });
  });

  // --- PDF Import ---
  app.post("/api/import/pdf", requireEditor, requireActiveSubscription, (req, res, next) => {
    pdfUpload.single("pdf")(req, res, (multerErr: any) => {
      if (multerErr) {
        if (multerErr.code === "LIMIT_FILE_SIZE") {
          return res.status(400).json({ message: "File too large. Maximum size is 20MB." });
        }
        return res.status(400).json({ message: multerErr.message || "File upload error. Please try again." });
      }
      next();
    });
  }, async (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "No PDF file uploaded. Please select a valid PDF file." });
      }

      console.log(`[PDF Import] File received: ${req.file.originalname} (${req.file.size} bytes, ${req.file.mimetype})`);
      console.log(`[PDF Import] Anthropic key set: ${isAiConfigured()}`);

      // Try to extract text with pdf-parse as a secondary signal (not required)
      let pageCount = 1;
      let textPreviewForResponse = "";
      try {
        const pdfData = await parsePDF(req.file.buffer);
        pageCount = pdfData.numpages ?? 1;
        textPreviewForResponse = pdfData.text?.substring(0, 400) ?? "";
        console.log(`[PDF Import] pdf-parse extracted ${pdfData.text?.length ?? 0} chars from ${pageCount} pages`);
      } catch {
        console.log(`[PDF Import] pdf-parse failed — sending raw PDF to Claude instead`);
      }

      console.log(`[PDF Import] Sending PDF buffer (${req.file.size} bytes) to Claude...`);

      let entries;
      try {
        // Send raw PDF to Claude — it reads the document directly (works with any PDF)
        entries = await analyzePDFBuffer(req.file.buffer, req.file.originalname);
        console.log(`[PDF Import] Claude returned ${entries.length} entries`);

        // If direct PDF analysis returned nothing but we have text, try text fallback
        if (entries.length === 0 && textPreviewForResponse.length > 50) {
          console.log(`[PDF Import] No entries from direct PDF, trying text fallback...`);
          const fullTextResult = await parsePDF(req.file.buffer);
          entries = await analyzePDFText(fullTextResult.text ?? "", req.file.originalname);
          console.log(`[PDF Import] Text fallback returned ${entries.length} entries`);
        }

        // Explicit typed error when no emission data could be identified
        if (entries.length === 0) {
          return res.status(422).json({
            error: "no_data_extracted",
            message: "No emission data could be identified in this PDF. The document may not contain recognizable GHG activity data. Try a utility bill, fuel receipt, or expense report.",
          });
        }
      } catch (aiErr: any) {
        console.error("[PDF Import] Claude API error:", aiErr?.status, aiErr?.message, JSON.stringify(aiErr?.error ?? {}));
        const status = aiErr?.status ?? 500;
        const msg = status === 401 || status === 403
          ? "AI service authentication failed. Please re-check the Anthropic integration."
          : status === 429
          ? "AI service is busy right now. Please wait a moment and try again."
          : `AI analysis failed: ${aiErr?.message ?? "Unknown error"}`;
        return res.status(503).json({ message: msg });
      }

      res.json({
        entries,
        pageCount,
        fileName: req.file.originalname,
        textPreview: textPreviewForResponse,
      });
    } catch (err: any) {
      console.error("[PDF Import] Unexpected error:", err);
      next(err);
    }
  });

  // --- Subscription enforcement on org-scoped data routes ---
  // Applies to all methods (GET/POST/PATCH/DELETE) under these prefixes.
  // Auth, billing, team, settings, and import routes are NOT included so users can always
  // manage their billing and account when their subscription is inactive.
  app.use("/api/clients", requireActiveSubscription);
  app.use("/api/projects", requireActiveSubscription);
  app.use("/api/emission-entries", requireActiveSubscription);
  app.use("/api/documents", requireActiveSubscription);
  app.use("/api/reduction-targets", requireActiveSubscription);
  app.use("/api/audit-logs", requireActiveSubscription);
  app.use("/api/export-all", requireActiveSubscription);

  // --- Clients ---
  app.get("/api/clients", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const user = (req as any).user as any;
    let clientList = await storage.getClients(orgId);
    // Consultants manage external clients only — filter out their own firm
    // if it was ever auto-created as a client (e.g. from a userType change).
    if (user?.userType === "consultant" && user?.companyClientId) {
      clientList = clientList.filter((c) => c.id !== user.companyClientId);
    }
    res.json(clientList);
  });

  app.get("/api/clients/:id", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const client = await storage.getClient(p(req.params.id), orgId);
    if (!client) return res.status(404).json({ message: "Client not found" });
    res.json(client);
  });

  app.post("/api/clients", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });

      // Enforce per-plan client limits (based on lifetime clients created, not current count).
      // Deleting a client does NOT free a slot — the limit is on total ever created.
      const org = await storage.getOrganization(orgId);
      const planTier = effectivePlanTier(org?.planTier);
      const planLimit = PLAN_LIMITS[planTier]?.maxClients ?? Infinity;
      const slotsUsed = org?.clientsCreatedTotal ?? 0;
      if (slotsUsed >= planLimit) {
        return res.status(403).json({
          message: `Your ${PLAN_NAMES[planTier]} plan includes up to ${planLimit} client account${planLimit === 1 ? "" : "s"}. You have used all ${planLimit} slots (slots are not freed when a client is deleted). Upgrade to add more clients.`,
        });
      }

      const parsed = insertClientSchema.parse({ ...req.body, organizationId: orgId });
      const client = await storage.createClient(parsed);

      // Increment the lifetime counter (never decremented on delete).
      await storage.incrementClientsCreatedTotal(orgId);

      await storage.createAuditLog({
        organizationId: orgId,
        projectId: undefined,
        action: "create_client",
        entityType: "client",
        entityId: client.id,
        newValue: client,
        notes: `Created client: ${client.name}`,
      });
      res.status(201).json(client);
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(formatZodError(err));
      }
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/clients/:id", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const client = await storage.getClient(p(req.params.id), orgId);
      if (!client) return res.status(404).json({ message: "Client not found" });

      const updated = await storage.updateClient(p(req.params.id), req.body, orgId);
      await storage.createAuditLog({
        organizationId: orgId,
        projectId: undefined,
        action: "update_client",
        entityType: "client",
        entityId: client.id,
        previousValue: client,
        newValue: updated,
        notes: `Updated client details: ${client.name}`,
      });
      res.json(updated);
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(formatZodError(err));
      }
      res.status(400).json({ message: err.message });
    }
  });

  app.delete("/api/clients/:id", requireAdmin, requireActiveSubscription, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const client = await storage.getClient(p(req.params.id), orgId);
    if (!client) return res.status(404).json({ message: "Client not found" });

    // Check if client has projects
    const projects = await storage.getProjects(orgId);
    const clientProjects = projects.filter(p => p.clientId === client.id);
    if (clientProjects.length > 0) {
      return res.status(400).json({
        message: "Cannot delete client with active projects. Delete the projects first."
      });
    }

    await storage.deleteClient(p(req.params.id), orgId);
    await storage.createAuditLog({
      organizationId: orgId,
      projectId: undefined,
      action: "delete_client",
      entityType: "client",
      entityId: p(req.params.id),
      previousValue: client,
      notes: `Deleted client: ${client.name}`,
    });
    res.status(204).send();
  });

  // --- Projects ---
  app.get("/api/projects", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const projects = await storage.getProjects(orgId);
    res.json(projects);
  });

  app.get("/api/projects/:id", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(404).json({ message: "Project not found" });
    res.json(project);
  });

  app.post("/api/projects", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      // US-first: assume the United States when no country is given, so new
      // projects report in US therms and gallons and match US grid factors.
      // An explicit country (including a non-US one) is always respected.
      const body = { ...req.body, organizationId: orgId };
      if (body.country == null || String(body.country).trim() === "") body.country = "US";
      const parsed = insertProjectSchema.parse(body);
      const location = normalizeProjectLocation(parsed);
      if (location.error) return res.status(400).json({ message: location.error });
      Object.assign(parsed, location.value);
      // Ensure the referenced client belongs to the caller's organization to
      // prevent creating projects against another org's clients.
      const owningClient = await storage.getClient(parsed.clientId, orgId);
      if (!owningClient) {
        return res.status(403).json({ message: "Access denied: client is not in your organization" });
      }
      const project = await storage.createProject(parsed);
      await storage.createAuditLog({
        organizationId: orgId,
        projectId: project.id,
        action: "create_project",
        entityType: "project",
        entityId: project.id,
        newValue: project,
        notes: `Created project: ${project.name}`,
      });
      res.status(201).json(project);
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(formatZodError(err));
      }
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/projects/:id", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const project = await storage.getProject(p(req.params.id), orgId);
      if (!project) return res.status(404).json({ message: "Project not found" });
      if (project.lockedAt) return res.status(409).json({ message: LOCKED_MESSAGE });

      if ("inventoryBoundary" in req.body) return res.status(400).json({ message: "Use reporting boundary decisions to preserve the audit trail" });
      const projectPatch = insertProjectSchema.omit({ organizationId: true }).partial().parse(req.body);
      if ("country" in projectPatch || "stateProvince" in projectPatch || "gridSubregion" in projectPatch) {
        // Changing the country clears a state and subregion that belonged to the old one.
        const countryChanged = "country" in projectPatch && (projectPatch.country || null) !== (project.country || null);
        const location = normalizeProjectLocation({
          country: "country" in projectPatch ? projectPatch.country : project.country,
          stateProvince: "stateProvince" in projectPatch ? projectPatch.stateProvince : countryChanged ? null : project.stateProvince,
          gridSubregion: "gridSubregion" in projectPatch ? projectPatch.gridSubregion : countryChanged || "stateProvince" in projectPatch ? null : project.gridSubregion,
        });
        if (location.error) return res.status(400).json({ message: location.error });
        Object.assign(projectPatch, location.value);
      }
      if (projectPatch.clientId && !await storage.getClient(projectPatch.clientId, orgId)) {
        return res.status(403).json({ message: "Access denied: client is not in your organization" });
      }
      const updated = await storage.updateProject(p(req.params.id), projectPatch, orgId);
      await storage.createAuditLog({
        organizationId: orgId,
        projectId: updated.id,
        action: "update_project",
        entityType: "project",
        entityId: project.id,
        previousValue: project,
        newValue: updated,
        notes: `Updated project details: ${project.name}`,
      });
      res.json(updated);
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(formatZodError(err));
      }
      res.status(400).json({ message: err.message });
    }
  });

  app.delete("/api/projects/:id", requireAdmin, requireActiveSubscription, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(404).json({ message: "Project not found" });

    await storage.deleteProject(p(req.params.id), orgId);
    await storage.createAuditLog({
      organizationId: orgId,
      projectId: null,
      action: "delete_project",
      entityType: "project",
      entityId: p(req.params.id),
      previousValue: project,
      notes: `Deleted project: ${project.name}`,
    });
    res.status(204).send();
  });

  // --- Emission Factors ---
  app.get("/api/emission-factors", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const factors = await storage.getEmissionFactors(orgId);
    res.json(factors);
  });

  // Best-match factor endpoint: returns the most location-specific factor for a category.
  // Location comes from the project (projectId) when given, else from country/state/subregion params.
  // Ranking lives in shared/locations.ts so the browser and server pick the same factor.
  app.get("/api/emission-factors/best-match", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const { category, country, state, subregion, unit, activity, projectId } = req.query as Record<string, string | undefined>;
    if (!category) return res.status(400).json({ message: "category is required" });

    let location: ProjectLocation = { country, stateProvince: state, gridSubregion: subregion };
    if (projectId) {
      const project = await storage.getProject(projectId, orgId);
      if (!project) return res.status(404).json({ message: "Project not found" });
      location = { country: project.country || country, stateProvince: project.stateProvince, gridSubregion: project.gridSubregion };
    }

    const allFactors = (await storage.getEmissionFactors(orgId)).filter(f => f.isActive !== false);
    const scope = ([1, 2, 3] as const).find(sc => scopeCategories[sc].some(c => c.key === category));
    if (scope) {
      // Same recommender as manual entry: method from the unit, fuel from the words, then location.
      const r = recommendFactors(allFactors as any[], { scope, scopeCategory: category, description: (activity ?? "").replace(/,/g, " "), activityUnit: unit, location });
      const top = r.recommended;
      if (!top) return res.json({ factor: null, matchType: "global", match: "none", auto: false });
      return res.json({
        factor: top.factor, matchType: legacyMatchType(top.match), match: top.match, matchLabel: top.locationLabel,
        auto: r.confidence === "high", confidence: r.confidence, method: r.method, reasons: top.reasons, guidance: r.guidance,
        location: describeLocation(location),
      });
    }
    let candidates = allFactors.filter(f =>
      f.category?.toLowerCase().includes(category.toLowerCase()) ||
      f.activityType?.toLowerCase().includes(category.toLowerCase())
    );
    if (unit) candidates = candidates.filter(f => activityUnitsCompatible(unit, f.unit));
    const best = bestFactorForLocation(candidates, location);
    if (!best.factor || !best.rank) return res.json({ factor: null, matchType: "global", match: "none", auto: false });
    res.json({
      factor: best.factor,
      matchType: legacyMatchType(best.rank.match),
      match: best.rank.match,
      matchLabel: best.rank.label,
      auto: best.auto,
      location: describeLocation(location),
    });
  });

  // Recommend the best factor for an entry from its scope, category, description, unit and project location.
  app.get("/api/emission-factors/recommend", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const q = req.query as Record<string, string | undefined>;
    const scope = Number(q.scope);
    if (![1, 2, 3].includes(scope) || !q.scopeCategory) return res.status(400).json({ message: "scope and scopeCategory are required" });
    let location: ProjectLocation = { country: q.country, stateProvince: q.state, gridSubregion: q.subregion };
    if (q.projectId) {
      const project = await storage.getProject(q.projectId, orgId);
      if (!project) return res.status(404).json({ message: "Project not found" });
      location = { country: project.country, stateProvince: project.stateProvince, gridSubregion: project.gridSubregion };
    }
    const factors = (await storage.getEmissionFactors(orgId)).filter(f => f.isActive !== false);
    const r = recommendFactors(factors as any[], { scope, scopeCategory: q.scopeCategory, description: q.description, activityUnit: q.unit, location });
    const slim = (x: any) => x && ({ ...x, factor: { id: x.factor.id, activityType: x.factor.activityType, category: x.factor.category, subcategory: x.factor.subcategory, unit: x.factor.unit, co2eFactor: x.factor.co2eFactor, region: x.factor.region, source: x.factor.source, sourceYear: x.factor.sourceYear, gwpSource: x.factor.gwpSource, gasCoverage: x.factor.gasCoverage, sourceLocation: x.factor.sourceLocation, sourceFile: x.factor.sourceFile } });
    res.json({ ...r, recommended: slim(r.recommended), alternatives: r.alternatives.map(slim), location: describeLocation(location) });
  });

  // Create a user-defined custom emission factor (scoped to the org).
  app.post("/api/emission-factors", requireEditor, async (req, res) => {
    try {
      const parsed = createCustomEmissionFactorSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json(formatZodError(parsed.error));
      }
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });

      // Enforce per-plan custom emission factor limit.
      const orgForLimits = await storage.getOrganization(orgId);
      const efPlanTier = effectivePlanTier(orgForLimits?.planTier);
      const efLimits = PLAN_LIMITS[efPlanTier] ?? PLAN_LIMITS[PLAN_TIERS.FREE];
      if (efLimits.maxCustomFactors !== Infinity) {
        const allFactors = await storage.getEmissionFactors(orgId);
        const customCount = allFactors.filter(f => f.isCustom && f.organizationId === orgId).length;
        if (customCount >= efLimits.maxCustomFactors) {
          return res.status(403).json({
            message: `Your ${PLAN_NAMES[efPlanTier]} plan allows up to ${efLimits.maxCustomFactors} custom emission factor${efLimits.maxCustomFactors === 1 ? "" : "s"}. Upgrade your plan to add more.`,
          });
        }
      }

      const d = parsed.data;
      const created = await storage.createEmissionFactor({
        category: d.category,
        subcategory: d.subcategory || null,
        scope: d.scope,
        scopeCategory: d.scopeCategory || null,
        activityType: d.activityType,
        unit: d.unit,
        co2Factor: d.co2eFactor,
        ch4Factor: 0,
        n2oFactor: 0,
        co2eFactor: d.co2eFactor,
        region: d.region || "Custom",
        country: d.country || null,
        source: d.source,
        sourceYear: d.sourceYear || null,
        methodology: d.methodology || null,
        notes: d.notes || null,
        organizationId: orgId,
        isCustom: true,
      } as any);
      await storage.createAuditLog({
        organizationId: orgId,
        action: "create_emission_factor",
        entityType: "emission_factor",
        entityId: created.id,
        newValue: created,
        userId: (req.user as any).id,
        notes: `Added custom emission factor: ${created.activityType} (${created.co2eFactor} kgCO2e/${created.unit})`,
      });
      res.status(201).json(created);
    } catch (err: any) {
      if (err instanceof z.ZodError) return res.status(400).json(formatZodError(err));
      res.status(400).json({ error: "server_error", message: err.message });
    }
  });

  app.delete("/api/emission-factors/:id", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const deleted = await storage.deleteEmissionFactor(p(req.params.id), orgId);
    if (!deleted) return res.status(404).json({ message: "Custom factor not found" });
    await storage.createAuditLog({
      organizationId: orgId,
      action: "delete_emission_factor",
      entityType: "emission_factor",
      entityId: p(req.params.id),
      userId: (req.user as any).id,
      notes: `Deleted custom emission factor ${p(req.params.id)}`,
    });
    res.status(204).send();
  });

  // --- AI Assistant (FAQ chatbot + help) ---
  app.post("/api/assistant/chat", requireAuth, async (req, res) => {
    try {
      const schema = z.object({
        messages: z.array(z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string().min(1).max(4000),
        })).min(1).max(40),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
      const reply = await getAssistantReply(parsed.data.messages);
      res.json({ reply });
    } catch (err: any) {
      console.error("[Assistant] error:", err?.message || err);
      res.status(503).json({ message: "The assistant is unavailable right now. Please try again in a moment." });
    }
  });

  // --- Emission Entries ---
  const listProjectEntries = async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const entries = await storage.getEmissionEntriesByProject(p(req.params.id), orgId);
    res.json(entries);
  };
  app.get("/api/projects/:id/emission-entries", requireAuth, listProjectEntries);
  // Convenience alias used by the UI and integration tests.
  app.get("/api/projects/:id/entries", requireAuth, listProjectEntries);

  // Automated data verification ("double-check") for every entry in a project.
  // Single source of truth: re-validates the actual entered data (math,
  // completeness, evidence, plausibility, factor suitability) across all scopes.
  app.get("/api/projects/:id/verification", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });

    const [entries, factors, documents] = await Promise.all([
      storage.getEmissionEntriesByProject(p(req.params.id), orgId),
      storage.getEmissionFactors(orgId),
      storage.getDocumentsByProject(p(req.params.id)),
    ]);

    const evidenceCountByEntry: Record<string, number> = {};
    for (const doc of documents) {
      if (doc.entryId) {
        evidenceCountByEntry[doc.entryId] = (evidenceCountByEntry[doc.entryId] || 0) + 1;
      }
    }

    res.json(runProjectVerification(entries, factors, evidenceCountByEntry));
  });

  // Data quality: per-entry 1-5 scores, emissions-weighted inventory score, and improvement priorities.
  app.get("/api/projects/:id/data-quality", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const [entries, factors] = await Promise.all([
      storage.getEmissionEntriesByProject(project.id, orgId),
      storage.getEmissionFactors(orgId),
    ]);
    const location = { country: project.country, stateProvince: project.stateProvince, gridSubregion: project.gridSubregion };
    const quality = scoreInventory(entries, location, new Map(factors.map(f => [f.id, f])));
    res.json({ ...quality, uncertainty: uncertaintyOf(entries, quality) });
  });

  // ── Disclosure center: one inventory mapped to SB 253, VSME, ESRS E1, IFRS S2 and CDP ──
  async function disclosureData(projectId: string, orgId: string) {
    const project = await storage.getProject(projectId, orgId);
    if (!project) return null;
    const [entries, factors, instruments] = await Promise.all([
      storage.getEmissionEntriesByProject(project.id, orgId),
      storage.getEmissionFactors(orgId),
      storage.getScope2Instruments(project.id),
    ]);
    const location = { country: project.country, stateProvince: project.stateProvince, gridSubregion: project.gridSubregion };
    const quality = scoreInventory(entries, location, new Map(factors.map(f => [f.id, f])));
    const summary = summarizeInventory(project, entries, instruments, quality, describeLocation(location) || null);
    return { project, summary, frameworks: buildDisclosures(summary), quality, uncertainty: uncertaintyOf(entries, quality) };
  }
  function uncertaintyOf(entries: Array<{ id: string; scope: number; totalCo2e: number | null; uncertaintyPct: number | null; description: string }>, quality: { entries: Array<{ entryId: string; score: 1 | 2 | 3 | 4 | 5 }> }) {
    const scores = new Map(quality.entries.map(q => [q.entryId, q.score]));
    return combineUncertainty(entries, id => scores.get(id));
  }

  // Action inbox: what needs attention across every inventory in the organization.
  app.get("/api/inbox", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const user = req.user as any;
    const [projectList, clientList, allEntries, members] = await Promise.all([
      storage.getProjects(orgId), storage.getClients(orgId), storage.getEmissionEntries(orgId), storage.getOrgMembers(orgId),
    ]);
    const inboxObligations = (await storage.getComplianceObligations(orgId)).map(o => {
      const u = obligationUrgency(o);
      return { id: o.id, projectId: o.projectId, regulationShort: regulationById(o.regulationId)?.shortName ?? o.regulationId, reportingYear: o.reportingYear, dueDate: o.dueDate, urgency: u.urgency, daysLeft: u.daysLeft };
    });
    const clientsById = new Map(clientList.map(c => [c.id, c.name]));
    const counts = new Map<string, number>();
    for (const e of allEntries) counts.set(e.projectId, (counts.get(e.projectId) ?? 0) + 1);
    const perProject = await Promise.all(projectList.map(async pr => {
      // Isolate each project: one inventory that can't be read (a transient DB
      // error, a bad snapshot) must not blank out the whole organisation's inbox.
      try {
        const [tasks, supplierRequests, shares] = await Promise.all([storage.getDataTasks(pr.id), storage.getSupplierRequests(pr.id), storage.getProjectShares(pr.id)]);
        let recalc: { projectId: string; message: string; deltaPct: number | null } | null = null;
        if (pr.signoffSnapshot && !pr.lockedAt) {
          try {
            const data = await disclosureData(pr.id, orgId);
            const a = data ? assessRecalculation(pr.signoffSnapshot, snapshotOf(data.summary), pr.recalcThresholdPct ?? 5, isBaseYearInventory(pr)) : null;
            if (a?.status === "significant") recalc = { projectId: pr.id, message: a.message, deltaPct: a.deltaPct };
          } catch (err) {
            console.error(`[inbox] recalculation check failed for project ${pr.id}:`, err);
          }
        }
        return { tasks, supplierRequests, shares, recalc };
      } catch (err) {
        console.error(`[inbox] could not load signals for project ${pr.id}:`, err);
        return { tasks: [], supplierRequests: [], shares: [], recalc: null };
      }
    }));
    const items = buildInbox({
      now: Date.now(), userId: user?.id, isAdmin: user?.role === "admin", orgMemberCount: members.length,
      projects: projectList.map(pr => ({ id: pr.id, name: pr.name, clientName: pr.clientId ? clientsById.get(pr.clientId) ?? null : null, createdAt: pr.createdAt, submittedAt: pr.submittedAt, submittedBy: pr.submittedBy, lockedAt: pr.lockedAt, entryCount: counts.get(pr.id) ?? 0 })),
      tasks: perProject.flatMap(x => x.tasks),
      supplierRequests: perProject.flatMap(x => x.supplierRequests),
      shares: perProject.flatMap(x => x.shares),
      recalculations: perProject.flatMap(x => (x.recalc ? [x.recalc] : [])),
      obligations: inboxObligations,
    });
    res.json({ items, counts: { high: items.filter(i => i.priority === "high").length, total: items.length } });
  });

  // Upload calendar: every dated thing the organization's inventories owe, on one
  // timeline — data-collection due dates, compliance filings and reporting-period
  // closes. Read-only; it reshapes what tasks, obligations and projects already hold.
  app.get("/api/calendar", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const [projectList, clientList, obligations] = await Promise.all([
      storage.getProjects(orgId), storage.getClients(orgId), storage.getComplianceObligations(orgId),
    ]);
    const clientsById = new Map(clientList.map(c => [c.id, c.name]));
    // Isolate each project: one inventory whose tasks can't be read must not blank
    // out the whole calendar.
    const perProjectTasks = await Promise.all(projectList.map(async pr => {
      try { return await storage.getDataTasks(pr.id); }
      catch (err) { console.error(`[calendar] could not load tasks for project ${pr.id}:`, err); return []; }
    }));
    const items = buildUploadCalendar({
      now: Date.now(),
      projects: projectList.map(pr => ({ id: pr.id, name: pr.name, clientName: pr.clientId ? clientsById.get(pr.clientId) ?? null : null, reportingPeriodEnd: pr.reportingPeriodEnd, lockedAt: pr.lockedAt })),
      tasks: perProjectTasks.flat().map(t => ({ id: t.id, projectId: t.projectId, title: t.title, status: t.status, dueDate: t.dueDate, assigneeName: t.assigneeName, assigneeEmail: t.assigneeEmail })),
      obligations: obligations.map(o => ({ id: o.id, projectId: o.projectId, regulationShort: regulationById(o.regulationId)?.shortName ?? o.regulationId, reportingYear: o.reportingYear, dueDate: o.dueDate, status: o.status })),
    });
    res.json({
      items,
      counts: {
        overdue: items.filter(i => i.tone === "overdue").length,
        soon: items.filter(i => i.tone === "soon").length,
        total: items.length,
      },
    });
  });

  // Consultant portfolio: every inventory in the organization with totals, quality,
  // sign-off and readiness, benchmarked against peers inside this organization only.
  app.get("/api/portfolio", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const [projectList, clientList, factors] = await Promise.all([storage.getProjects(orgId), storage.getClients(orgId), storage.getEmissionFactors(orgId)]);
    const clientsById = new Map(clientList.map(c => [c.id, c]));
    const factorsById = new Map(factors.map(f => [f.id, f]));
    const rows: PortfolioRow[] = [];
    for (const project of projectList) {
      const [entries, instruments] = await Promise.all([storage.getEmissionEntriesByProject(project.id, orgId), storage.getScope2Instruments(project.id)]);
      const location = { country: project.country, stateProvince: project.stateProvince, gridSubregion: project.gridSubregion };
      const quality = scoreInventory(entries, location, factorsById);
      const summary = summarizeInventory(project, entries, instruments, quality, null);
      const client = project.clientId ? clientsById.get(project.clientId) : undefined;
      rows.push({
        projectId: project.id,
        projectName: project.name,
        clientId: project.clientId ?? null,
        clientName: client?.name ?? null,
        industry: client?.industry ?? null,
        periodEnd: summary.period.end,
        totalMarketT: summary.totalMarketT,
        totalLocationT: summary.totalLocationT,
        scope1T: summary.scope1T,
        scope2MarketT: summary.scope2.marketT,
        scope3T: summary.scope3T,
        entryCount: entries.length,
        qualityScore: entries.length ? quality.score : null,
        qualityGrade: entries.length ? quality.grade : null,
        verifiedShare: summary.verifiedShare,
        readiness: Object.fromEntries(buildDisclosures(summary).map(f => [f.key, f.readiness])),
        signoff: project.lockedAt ? "approved" : project.submittedAt ? "submitted" : "draft",
        perRevenueM: summary.intensity.perRevenue?.market ?? null,
        revenueCurrency: summary.intensity.perRevenue ? (project.revenueCurrency || "USD") : null,
        perEmployee: summary.intensity.perEmployee?.market ?? null,
      });
    }
    const benchmarks = benchmarkRows(rows);
    res.json({
      totals: portfolioTotals(rows),
      rows: rows.map(r => ({ ...r, benchmarks: benchmarks.get(r.projectId) ?? [] })),
    });
  });

  // Year-over-year: compare with another inventory (default: the same client's previous period).
  app.get("/api/projects/:id/comparison", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const all = await storage.getProjects(orgId);
    const candidates = all
      .filter(x => x.id !== project.id && (!project.clientId || x.clientId === project.clientId))
      .sort((a, b) => String(b.reportingPeriodEnd).localeCompare(String(a.reportingPeriodEnd)));
    const requested = typeof req.query.with === "string" ? req.query.with : null;
    const other = requested
      ? candidates.find(x => x.id === requested)
      : candidates.find(x => String(x.reportingPeriodEnd) < String(project.reportingPeriodStart)) ?? candidates[0];
    const options = candidates.map(x => ({ id: x.id, name: x.name, periodStart: x.reportingPeriodStart, periodEnd: x.reportingPeriodEnd }));
    if (requested && !other) return res.status(404).json({ message: "That inventory is not available for comparison." });
    if (!other) return res.json({ previous: null, options, comparison: null });
    const [prevEntries, curEntries] = await Promise.all([
      storage.getEmissionEntriesByProject(other.id, orgId),
      storage.getEmissionEntriesByProject(project.id, orgId),
    ]);
    res.json({
      previous: { id: other.id, name: other.name, periodStart: other.reportingPeriodStart, periodEnd: other.reportingPeriodEnd },
      options,
      comparison: compareInventories(prevEntries as any, curEntries as any),
    });
  });

  app.get("/api/projects/:id/disclosures", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const data = await disclosureData(p(req.params.id), orgId);
    if (!data) return res.status(403).json({ message: "Access denied" });
    res.json({ summary: data.summary, frameworks: data.frameworks, quality: { score: data.quality.score, grade: data.quality.grade } });
  });

  app.get("/api/projects/:id/disclosures.csv", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const data = await disclosureData(p(req.params.id), orgId);
    if (!data) return res.status(403).json({ message: "Access denied" });
    const key = typeof req.query.framework === "string" ? req.query.framework : "";
    const selected = key ? data.frameworks.filter(f => f.key === key) : data.frameworks;
    if (!selected.length) return res.status(404).json({ message: "Unknown framework" });
    const safeName = data.project.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "project";
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}-${key || "all-frameworks"}-disclosures.csv"`);
    res.send(disclosuresToCsv(selected));
  });

  // ── Assurance pack and readiness ────────────────────────────────────────────
  async function assuranceData(projectId: string, orgId: string) {
    const project = await storage.getProject(projectId, orgId);
    if (!project) return null;
    const [entries, factors, members] = await Promise.all([
      storage.getEmissionEntriesByProject(project.id, orgId), storage.getEmissionFactors(orgId), storage.getOrgMembers(orgId),
    ]);
    const factorById = new Map(factors.map(f => [f.id, f]));
    const userName = (id: string | null | undefined) => (id ? members.find(m => m.id === id)?.username ?? id : null);
    const catLabel = (scope: number, key: string | null) => scopeCategories[scope as 1 | 2 | 3]?.find(c => c.key === key)?.label ?? key ?? "";
    const evidence: EvidenceRow[] = entries.map(e => {
      const f = e.emissionFactorId ? factorById.get(e.emissionFactorId) : undefined;
      const snap = (e.factorSnapshot ?? {}) as any;
      const factorName = f?.activityType ?? snap.activityType ?? (e.customFactorSource ? "Custom factor" : "Direct entry");
      const factorValue = f ? `${f.co2eFactor} ${f.unit}` : snap.co2eFactor ? `${snap.co2eFactor} ${snap.unit ?? ""}` : (e.customEmissionFactor != null ? `${e.customEmissionFactor}` : "n/a");
      const source = (f as any)?.source ?? snap.source ?? e.customFactorSource ?? "direct";
      const sourceLocation = (f as any)?.sourceLocation ?? snap.sourceLocation ?? "";
      const checksum = ((f as any)?.sourceFileSha256 ?? snap.sourceFileSha256 ?? "").slice(0, 16);
      return {
        scope: e.scope, category: catLabel(e.scope, e.scopeCategory), description: e.description,
        activity: e.activityData != null ? `${e.activityData} ${e.activityUnit ?? ""}`.trim() : "",
        factor: String(factorName), factorValue: String(factorValue),
        source: String(source), sourceLocation: String(sourceLocation), checksum: String(checksum),
        evidence: e.evidenceReference ?? "", dataQuality: e.dataQuality ?? "", verification: (e.verificationStatus ?? "unverified").replace(/_/g, " "),
        uncertaintyPct: e.uncertaintyPct != null ? String(e.uncertaintyPct) : "default",
        tco2e: Math.round((e.totalCo2e ?? 0) / 10) / 100,
      };
    });
    const boundaryDecisionCount = Object.keys(project.inventoryBoundary ?? {}).length;
    const readiness = assessAssurance({
      entries: entries.map(e => ({ id: e.id, scope: e.scope, description: e.description, totalCo2e: e.totalCo2e, evidenceReference: e.evidenceReference, verificationStatus: e.verificationStatus, emissionFactorId: e.emissionFactorId, customFactorSource: e.customFactorSource, factorSnapshot: e.factorSnapshot, dataQuality: e.dataQuality, uncertaintyPct: e.uncertaintyPct })),
      signedOff: !!project.lockedAt, boundaryDecisionCount, baseYear: project.baselineYear ?? null,
    });
    const signoff = { submittedBy: userName(project.submittedBy), submittedAt: project.submittedAt, approvedBy: userName(project.lockedBy), approvedAt: project.lockedAt };
    return { project, evidence, readiness, signoff, factorLibraryVersion: factors[0]?.libraryVersion ?? null };
  }

  app.get("/api/projects/:id/assurance", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const data = await assuranceData(p(req.params.id), orgId);
    if (!data) return res.status(403).json({ message: "Access denied" });
    res.json(data.readiness);
  });

  app.get("/api/projects/:id/assurance-pack.csv", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const data = await assuranceData(p(req.params.id), orgId);
    if (!data) return res.status(403).json({ message: "Access denied" });
    const safe = data.project.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "inventory";
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safe}-evidence-index.csv"`);
    res.send(evidenceCsv(data.evidence));
  });

  app.get("/api/projects/:id/assurance-pack.pdf", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    try {
      const data = await assuranceData(p(req.params.id), orgId);
      if (!data) return res.status(403).json({ message: "Access denied" });
      const [org, client, discl] = await Promise.all([storage.getOrganization(orgId), data.project.clientId ? storage.getClient(data.project.clientId, orgId) : Promise.resolve(undefined), disclosureData(data.project.id, orgId)]);
      const pdf = await generateAssurancePack({
        readiness: data.readiness, evidence: data.evidence, inventoryName: data.project.name, clientName: client?.name ?? null,
        period: { start: String(data.project.reportingPeriodStart), end: String(data.project.reportingPeriodEnd) },
        location: discl?.summary.location ?? null, baseYear: data.project.baselineYear ?? null,
        consolidationApproach: data.project.consolidationApproach ?? null, signoff: data.signoff,
        boundaryLines: boundaryReportLines(data.project.inventoryBoundary), factorLibraryVersion: data.factorLibraryVersion,
        brand: { name: org?.firmName || org?.name || "Headwaters", color: org?.brandColor, whiteLabel: !!org?.whiteLabel },
      });
      const safe = data.project.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "inventory";
      await storage.createAuditLog({ organizationId: orgId, projectId: data.project.id, action: "export_assurance_pack", entityType: "project", entityId: data.project.id, userId: (req.user as any)?.id, notes: "Exported assurance pack" });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${safe}-assurance-pack.pdf"`);
      res.send(Buffer.from(pdf));
    } catch (err) {
      console.error(`[assurance-pack.pdf] failed for project ${req.params.id}:`, err);
      if (!res.headersSent) res.status(500).json({ message: "Could not generate the assurance pack. Please try again." });
    }
  });

  app.get("/api/projects/:id/disclosures.pdf", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    try {
      const data = await disclosureData(p(req.params.id), orgId);
      if (!data) return res.status(403).json({ message: "Access denied" });
      const key = typeof req.query.framework === "string" ? req.query.framework : "";
      const selected = key ? data.frameworks.filter(f => f.key === key) : data.frameworks;
      if (!selected.length) return res.status(404).json({ message: "Unknown framework" });
      const [org, client] = await Promise.all([
        storage.getOrganization(orgId),
        data.project.clientId ? storage.getClient(data.project.clientId, orgId) : Promise.resolve(undefined),
      ]);
      let logo: { data: Buffer; type: string } | undefined;
      if (org?.logoUrl) { try { logo = await logoStorage.read(orgId, org.logoUrl); } catch { logo = undefined; } }
      const pdf = await generateDisclosurePdf({
        summary: data.summary, frameworks: selected, inventoryName: data.project.name, clientName: client?.name ?? null,
        quality: data.quality.score != null ? { score: data.quality.score, grade: data.quality.grade } : null,
        boundaryLines: boundaryReportLines(data.project.inventoryBoundary),
        uncertainty: data.uncertainty.pct != null ? { pct: data.uncertainty.pct, rating: data.uncertainty.rating!, lowT: data.uncertainty.lowT, highT: data.uncertainty.highT } : null,
        signedOffAt: data.project.lockedAt ?? null,
        brand: { name: org?.firmName || org?.name || "Headwaters", color: org?.brandColor, whiteLabel: !!org?.whiteLabel, logo },
      });
      const safeName = data.project.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "project";
      await storage.createAuditLog({ organizationId: orgId, projectId: data.project.id, action: "export_disclosure_pdf", entityType: "project", entityId: data.project.id, userId: (req.user as any)?.id, notes: `Exported ${key || "all frameworks"} disclosure PDF` });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}-${key || "all-frameworks"}-disclosure.pdf"`);
      res.send(Buffer.from(pdf));
    } catch (err) {
      console.error(`[disclosures.pdf] failed for project ${req.params.id}:`, err);
      if (!res.headersSent) res.status(500).json({ message: "Could not generate the disclosure PDF. Please try again." });
    }
  });

  // Data-collection checklist PDF. The client pages (public checklist, the
  // planner, a shared client checklist, and a project's data requests) build
  // the checklist and POST it here for one real PDF download — no popup, no
  // print dialog. Caps keep the render bounded; it renders only text the
  // caller sent, so it needs no org data and stays available to the public
  // checklist page.
  const checklistStr = (max: number) => z.string().max(max).transform((s) => s.trim());
  const checklistPdfSchema = z.object({
    title: checklistStr(120).pipe(z.string().min(1)),
    subtitle: checklistStr(200).optional(),
    intro: checklistStr(800).optional(),
    brand: z.object({ name: checklistStr(120).optional(), color: z.string().max(16).optional() }).optional(),
    sections: z.array(z.object({
      heading: checklistStr(120).pipe(z.string().min(1)),
      items: z.array(z.object({
        title: checklistStr(240).pipe(z.string().min(1)),
        badges: z.array(checklistStr(80)).max(6).optional(),
        why: checklistStr(500).optional(),
        what: z.array(checklistStr(240)).max(40).optional(),
        where: z.array(checklistStr(240)).max(40).optional(),
      })).max(80),
    })).min(1).max(8),
  });
  app.post("/api/checklist.pdf", async (req, res) => {
    const parsed = checklistPdfSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const totalItems = parsed.data.sections.reduce((n, s) => n + s.items.length, 0);
    if (totalItems > 300) return res.status(400).json({ message: "Checklist is too large to export." });
    try {
      const pdf = await generateChecklistPdf(parsed.data);
      const safe = parsed.data.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "checklist";
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${safe}.pdf"`);
      res.send(Buffer.from(pdf));
    } catch (err) {
      console.error("[checklist.pdf] failed:", err);
      if (!res.headersSent) res.status(500).json({ message: "Could not generate the checklist PDF. Please try again." });
    }
  });

  // ── Inventory sign-off: preparer submits, a different admin approves (locks), admins reopen with a reason ──
  const signoffState = (pr: { submittedAt: Date | null; lockedAt: Date | null }) =>
    pr.lockedAt ? "approved" : pr.submittedAt ? "submitted" : "draft";

  app.post("/api/projects/:id/signoff/submit", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    const userId = (req.user as any)?.id;
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    if (project.lockedAt) return res.status(409).json({ message: "Already signed off." });
    const entries = await storage.getEmissionEntriesByProject(project.id, orgId);
    if (!entries.length) return res.status(400).json({ message: "Add emission entries before submitting for sign-off." });
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 2000) : null;
    const updated = await storage.updateProjectSignoff(project.id, { submittedAt: new Date(), submittedBy: userId, signoffNote: note });
    await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "signoff_submit", entityType: "project", entityId: project.id, userId, previousValue: { state: signoffState(project) }, newValue: { state: "submitted", note }, notes: "Submitted inventory for sign-off" });
    res.json({ ...updated, signoffState: signoffState(updated) });
  });

  app.post("/api/projects/:id/signoff/approve", requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    const userId = (req.user as any)?.id;
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    if (project.lockedAt) return res.status(409).json({ message: "Already signed off." });
    if (!project.submittedAt) return res.status(400).json({ message: "Submit the inventory for sign-off first." });
    let selfApproved = false;
    if (project.submittedBy === userId) {
      const members = await storage.getOrgMembers(orgId);
      if (members.length > 1) return res.status(403).json({ message: "A different admin must approve: the person who submitted an inventory cannot also sign it off." });
      selfApproved = true; // single-member organisation: no second person exists
    }
    // Snapshot the totals so later edits can be checked against the recalculation threshold.
    const data = await disclosureData(project.id, orgId);
    const snapshot = snapshotOf(data!.summary);
    const recalculation = assessRecalculation(project.signoffSnapshot, snapshot, project.recalcThresholdPct ?? 5, isBaseYearInventory(project));
    const updated = await storage.updateProjectSignoff(project.id, { lockedAt: new Date(), lockedBy: userId, signoffSnapshot: snapshot });
    await contributeBenchmarkSample(project, data!, orgId);
    const restated = recalculation.status === "significant" || recalculation.status === "below_threshold";
    await storage.createAuditLog({
      organizationId: orgId, projectId: project.id, action: "signoff_approve", entityType: "project", entityId: project.id, userId,
      previousValue: { state: "submitted", snapshot: project.signoffSnapshot ?? null },
      newValue: { state: "approved", selfApproved, snapshot, recalculation: restated ? recalculation : undefined },
      notes: `${selfApproved ? "Signed off and locked (self-approved: single-member organisation)" : "Signed off and locked"}${restated ? `. Restatement since previous sign-off: ${recalculation.message}` : ""}`,
    });
    res.json({ ...updated, signoffState: signoffState(updated), selfApproved, recalculation });
  });

  app.get("/api/projects/:id/recalculation", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const data = await disclosureData(p(req.params.id), orgId);
    if (!data) return res.status(403).json({ message: "Access denied" });
    res.json(assessRecalculation(data.project.signoffSnapshot, snapshotOf(data.summary), data.project.recalcThresholdPct ?? 5, isBaseYearInventory(data.project)));
  });

  app.post("/api/projects/:id/signoff/reopen", requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    const userId = (req.user as any)?.id;
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (reason.length < 10) return res.status(400).json({ message: "Explain why the inventory is being reopened (at least 10 characters). The reason is kept in the audit trail." });
    if (!project.lockedAt && !project.submittedAt) return res.status(400).json({ message: "This inventory is not submitted or locked." });
    const updated = await storage.updateProjectSignoff(project.id, { submittedAt: null, submittedBy: null, lockedAt: null, lockedBy: null });
    await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "signoff_reopen", entityType: "project", entityId: project.id, userId, previousValue: { state: signoffState(project), lockedAt: project.lockedAt, lockedBy: project.lockedBy }, newValue: { state: "draft", reason }, notes: `Reopened inventory: ${reason.slice(0, 500)}` });
    res.json({ ...updated, signoffState: signoffState(updated) });
  });

  // ── Scope 2 contractual instruments (market-based method) ──
  app.get("/api/projects/:id/instruments", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const instruments = await storage.getScope2Instruments(project.id);
    res.json(instruments.map(i => ({ ...i, assessment: assessInstrument(i) })));
  });

  app.post("/api/projects/:id/instruments", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    if (project.lockedAt) return res.status(409).json({ message: "This inventory is signed off and locked. Reopen it to make changes." });
    const parsed = insertScope2InstrumentSchema.safeParse({ ...req.body, projectId: project.id });
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const created = await storage.createScope2Instrument(parsed.data);
    await storage.createAuditLog({
      organizationId: orgId, projectId: project.id, action: "create_scope2_instrument", entityType: "scope2_instrument",
      entityId: created.id, newValue: created, userId: (req.user as any)?.id, notes: `Added Scope 2 instrument: ${created.description}`,
    });
    res.status(201).json({ ...created, assessment: assessInstrument(created) });
  });

  app.delete("/api/projects/:id/instruments/:instrumentId", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    if (project.lockedAt) return res.status(409).json({ message: "This inventory is signed off and locked. Reopen it to make changes." });
    const deleted = await storage.deleteScope2Instrument(p(req.params.instrumentId), project.id);
    if (!deleted) return res.status(404).json({ message: "Instrument not found" });
    await storage.createAuditLog({
      organizationId: orgId, projectId: project.id, action: "delete_scope2_instrument", entityType: "scope2_instrument",
      entityId: p(req.params.instrumentId), userId: (req.user as any)?.id, notes: "Removed Scope 2 instrument",
    });
    res.status(204).send();
  });

  // ── Scope 3 Category 3 from Scope 1 fuels and Scope 2 electricity ───────────
  const CAT3_EVIDENCE = "Auto Category 3 from entry ";
  async function cat3Plan(projectId: string, orgId: string, lossRatePct: number) {
    const project = await storage.getProject(projectId, orgId);
    if (!project) return null;
    const [entries, factors] = await Promise.all([storage.getEmissionEntriesByProject(project.id, orgId), storage.getEmissionFactors(orgId)]);
    const byId = new Map(factors.map(f => [f.id, f]));
    const sources = entries.filter(e => !(e.evidenceReference ?? "").startsWith(CAT3_EVIDENCE)).map(e => ({
      id: e.id, scope: e.scope, scopeCategory: e.scopeCategory, description: e.description, activityData: e.activityData, activityUnit: e.activityUnit,
      totalCo2e: e.totalCo2e, factorActivityType: e.emissionFactorId ? byId.get(e.emissionFactorId)?.activityType ?? null : null,
    }));
    const plan = planCat3(sources, factors as any, { country: project.country, lossRatePct });
    const existing = entries.filter(e => (e.evidenceReference ?? "").startsWith(CAT3_EVIDENCE));
    return { project, plan, existing, byId };
  }
  const lossRateOf = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 30 ? n : 5; };

  app.get("/api/projects/:id/cat3", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const data = await cat3Plan(p(req.params.id), orgId, lossRateOf(req.query.lossRatePct));
    if (!data) return res.status(403).json({ message: "Access denied" });
    res.json({ ...data.plan, existingCount: data.existing.length, existingKg: data.existing.reduce((s, e) => s + (e.totalCo2e ?? 0), 0), locked: !!data.project.lockedAt, country: data.project.country });
  });

  app.post("/api/projects/:id/cat3", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const lossRatePct = lossRateOf(req.body?.lossRatePct);
    const data = await cat3Plan(p(req.params.id), orgId, lossRatePct);
    if (!data) return res.status(403).json({ message: "Access denied" });
    if (data.project.lockedAt) return res.status(409).json({ message: LOCKED_MESSAGE });
    const userId = (req.user as any)?.id;
    for (const old of data.existing) await storage.deleteEmissionEntry(old.id);
    let created = 0;
    for (const line of data.plan.lines) {
      const ef = line.factorId ? data.byId.get(line.factorId) : undefined;
      const calc = ef
        ? calculateWithEmissionFactor(line.activity, ef.unit.replace(/^kgCO2e\//, ""), ef as any)
        : calculateDirectCo2e(line.kg, "kgCO2e", line.factorLabel);
      const entry = await storage.createEmissionEntry({
        projectId: data.project.id, scope: 3, scopeCategory: "cat3_fuel_energy", description: line.description,
        activityData: line.activity, activityUnit: ef ? ef.unit.replace(/^kgCO2e\//, "") : line.activityUnit,
        emissionFactorId: ef?.id, customFactorSource: ef ? undefined : line.factorLabel,
        co2Emissions: calc.co2_kg, ch4Emissions: calc.ch4_kg, n2oEmissions: calc.n2o_kg, totalCo2e: calc.co2e_kg,
        dataQuality: line.estimated ? "estimated" : "calculated",
        evidenceReference: `${CAT3_EVIDENCE}${line.sourceEntryId}`,
        notes: `${line.part}: ${line.method}`,
        calculationMethod: calc.calcMethod || `${CAT3_METHOD_PREFIX}: ${line.method}`,
        factorSnapshot: (calc as any).factorSnapshot, methodologyReference: "GHG Protocol Scope 3 Standard, Category 3", gwpSource: calc.gwpUsed,
        verificationStatus: "unverified",
      } as any);
      created++;
      void entry;
    }
    await storage.createAuditLog({
      organizationId: orgId, projectId: data.project.id, action: "generate_cat3", entityType: "project", entityId: data.project.id, userId,
      newValue: { created, replaced: data.existing.length, totalKg: data.plan.totalKg, lossRatePct, skipped: data.plan.skipped },
      notes: `Generated ${created} Category 3 entries (${(data.plan.totalKg / 1000).toFixed(2)} tCO2e), replacing ${data.existing.length}. Grid loss rate ${lossRatePct}%.`,
    });
    res.json({ created, replaced: data.existing.length, totalKg: data.plan.totalKg, skipped: data.plan.skipped });
  });

  app.get("/api/projects/:id/scope3-screening", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const [entries, client] = await Promise.all([
      storage.getEmissionEntriesByProject(project.id, orgId),
      project.clientId ? storage.getClient(project.clientId, orgId) : Promise.resolve(undefined),
    ]);
    const requested = typeof req.query.industry === "string" && req.query.industry in industryLabels ? req.query.industry as Industry : null;
    const industry = requested ?? classifyIndustry(client?.industry);
    const byCat: Record<string, number> = {};
    for (const e of entries) if (e.scope === 3 && e.scopeCategory) byCat[e.scopeCategory] = (byCat[e.scopeCategory] ?? 0) + (e.totalCo2e ?? 0) / 1000;
    const boundary = project.inventoryBoundary ?? {};
    res.json({
      industry, industryLabel: industryLabels[industry], clientIndustry: client?.industry ?? null, locked: !!project.lockedAt,
      categories: screenCategories(industry, byCat).map(c => ({ ...c, decision: boundary[`category:3:${c.key}`] ?? null })),
    });
  });

  // ── Reduction plan: actions, MAC curve and gap to target ─────────────────────
  app.get("/api/projects/:id/reduction-plan", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const data = await disclosureData(p(req.params.id), orgId);
    if (!data) return res.status(403).json({ message: "Access denied" });
    const { project, summary } = data;
    const [actions, targets, entries] = await Promise.all([
      storage.getReductionActions(project.id),
      storage.getReductionTargetsByProject(project.id),
      storage.getEmissionEntriesByProject(project.id, orgId),
    ]);
    const rate = (project.planDiscountRatePct ?? 8) / 100;
    const planActions = actions.map(a => ({ ...a, abatementT: a.abatementT, costPerTonne: costPerTonne(a, rate) }));
    const scopeT: Record<number, number> = { 1: summary.scope1T, 2: summary.scope2.marketT, 3: summary.scope3T };
    const gaps = targets.map(t => {
      const inScope = t.scope ? planActions.filter(a => a.scope === t.scope) : planActions;
      const current = t.scope ? scopeT[t.scope] ?? 0 : summary.totalMarketT;
      return { targetId: t.id, scope: t.scope, notes: t.notes, ...targetGap({ targetYear: t.targetYear, baselineT: t.baselineEmissions / 1000, reductionPct: t.targetReductionPct }, current, inScope) };
    });
    const byCategoryT: Record<string, number> = {};
    for (const e of entries) {
      const k = e.scopeCategory ?? "";
      byCategoryT[k] = (byCategoryT[k] ?? 0) + (e.totalCo2e ?? 0) / 1000;
    }
    // Scope 2 suggestions use market-based totals so instruments already bought are not counted twice.
    if (byCategoryT.purchased_electricity) byCategoryT.purchased_electricity = Math.min(byCategoryT.purchased_electricity, summary.scope2.marketT);
    const existing = new Set(actions.map(a => a.name.toLowerCase()));
    const macc = buildMacc(planActions, rate);
    res.json({
      discountRatePct: project.planDiscountRatePct ?? 8,
      currentT: summary.totalMarketT,
      scopeT,
      actions: planActions.sort((a, b) => (a.costPerTonne ?? Infinity) - (b.costPerTonne ?? Infinity)),
      macc: macc.bars,
      uncostedIds: macc.uncosted.map(a => a.id),
      totals: {
        abatementT: planActions.reduce((s, a) => s + a.abatementT, 0),
        annualNetCost: macc.bars.reduce((s, b) => s + b.annualCost, 0),
        capex: planActions.reduce((s, a) => s + (a.capex ?? 0), 0),
      },
      gaps,
      suggestions: suggestActions(byCategoryT).filter(s => !existing.has(s.name.toLowerCase())),
    });
  });

  app.post("/api/projects/:id/reduction-actions", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const parsed = insertReductionActionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const created = await storage.createReductionAction({ ...parsed.data, projectId: project.id });
    await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "create_reduction_action", entityType: "reduction_action", entityId: created.id, userId: (req.user as any)?.id, newValue: created, notes: `Added reduction action: ${created.name}` });
    res.status(201).json(created);
  });

  app.patch("/api/projects/:id/reduction-actions/:actionId", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const parsed = insertReductionActionSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const fields = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in (req.body ?? {})));
    const updated = await storage.updateReductionAction(p(req.params.actionId), project.id, fields);
    if (!updated) return res.status(404).json({ message: "Action not found" });
    res.json(updated);
  });

  app.delete("/api/projects/:id/reduction-actions/:actionId", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    if (!await storage.deleteReductionAction(p(req.params.actionId), project.id)) return res.status(404).json({ message: "Action not found" });
    await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "delete_reduction_action", entityType: "reduction_action", entityId: p(req.params.actionId), userId: (req.user as any)?.id, notes: "Removed reduction action" });
    res.status(204).send();
  });

  // Public token endpoints (supplier forms, client share links) share one rate limit.
  const supplierPublicLimit = process.env.NODE_ENV === "test" ? ((_q: Request, _r: Response, n: () => void) => n()) : createRateLimiter(30, 15 * 60 * 1000);

  app.get("/api/projects/:id/upgrades", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const [entries, tasks, requests] = await Promise.all([storage.getEmissionEntriesByProject(project.id, orgId), storage.getDataTasks(project.id), storage.getSupplierRequests(project.id)]);
    res.json(upgradePaths(entries, {
      openTaskTitles: new Set(tasks.filter(t => t.status !== "cancelled").map(t => t.title)),
      requestedEntryIds: new Set(requests.filter(r => r.status !== "cancelled" && r.replacesEntryId).map(r => r.replacesEntryId!)),
    }).slice(0, 8));
  });

  // ── Inventory templates ─────────────────────────────────────────────────────
  app.get("/api/templates", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const saved = await storage.getProjectTemplates(orgId);
    const summarize = (pl: TemplatePayload) => ({ boundary: pl.boundary.length, dataTasks: pl.dataTasks.length, reductionActions: pl.reductionActions.length });
    res.json([
      ...saved.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)).map(t => ({ id: t.id, name: t.name, description: t.description, builtin: false, counts: summarize(t.payload as unknown as TemplatePayload) })),
      ...BUILTIN_TEMPLATES.map(t => ({ id: t.id, name: t.name, description: t.description, builtin: true, counts: summarize(t.payload) })),
    ]);
  });

  app.post("/api/projects/:id/templates", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const parsed = z.object({ name: z.string().trim().min(1).max(120), description: z.string().trim().max(500).optional() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const [tasks, actions] = await Promise.all([storage.getDataTasks(project.id), storage.getReductionActions(project.id)]);
    const payload: TemplatePayload = {
      boundary: Object.entries(project.inventoryBoundary ?? {}).map(([target, d]) => ({ target, status: d.status, reason: d.reason })),
      dataTasks: tasks.filter(t => t.status !== "cancelled").map(t => ({ title: t.title, details: t.details ?? undefined, scopeCategory: t.scopeCategory ?? undefined })),
      reductionActions: actions.map(a => ({ name: a.name, category: a.category, scope: a.scope, lifetimeYears: a.lifetimeYears, notes: a.notes })),
      settings: { consolidationApproach: project.consolidationApproach, recalcThresholdPct: project.recalcThresholdPct, planDiscountRatePct: project.planDiscountRatePct },
    };
    const created = await storage.createProjectTemplate({ organizationId: orgId, name: parsed.data.name, description: parsed.data.description || null, payload: payload as unknown as Record<string, unknown>, createdBy: (req.user as any)?.id });
    res.status(201).json({ id: created.id, name: created.name, counts: { boundary: payload.boundary.length, dataTasks: payload.dataTasks.length, reductionActions: payload.reductionActions.length } });
  });

  app.delete("/api/templates/:id", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    if (!await storage.deleteProjectTemplate(p(req.params.id), orgId)) return res.status(404).json({ message: "Template not found" });
    res.status(204).send();
  });

  app.post("/api/projects/:id/apply-template", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    if (project.lockedAt) return res.status(409).json({ message: LOCKED_MESSAGE });
    const templateId = String(req.body?.templateId ?? "");
    const builtin = BUILTIN_TEMPLATES.find(t => t.id === templateId);
    const saved = builtin ? null : (await storage.getProjectTemplates(orgId)).find(t => t.id === templateId);
    if (!builtin && !saved) return res.status(404).json({ message: "Template not found" });
    const parsed = templatePayloadSchema.safeParse(builtin ? builtin.payload : saved!.payload);
    if (!parsed.success) return res.status(400).json({ message: "This template is damaged and cannot be applied." });
    const pl = parsed.data;
    const userId = (req.user as any)?.id;
    const dueInDays = Math.min(Math.max(Number(req.body?.dueInDays) || 14, 1), 180);
    const counts = { boundary: 0, dataTasks: 0, reductionActions: 0, settings: 0 };

    const existing = project.inventoryBoundary ?? {};
    for (const b of pl.boundary) {
      if (existing[b.target] || !boundaryTargets.some(t => t.key === b.target)) continue;
      await storage.setBoundaryDecision(project.id, orgId, b.target, { status: b.status, reason: b.reason, updatedAt: new Date().toISOString(), updatedBy: userId }, req.ip);
      counts.boundary++;
    }
    const taskTitles = new Set((await storage.getDataTasks(project.id)).filter(t => t.status !== "cancelled").map(t => t.title));
    for (const t of pl.dataTasks) {
      if (taskTitles.has(t.title)) continue;
      await storage.createDataTask({ organizationId: orgId, projectId: project.id, title: t.title, details: t.details ?? null, scopeCategory: t.scopeCategory ?? null, dueDate: new Date(Date.now() + dueInDays * 86_400_000), token: randomBytes(32).toString("hex"), createdBy: userId });
      counts.dataTasks++;
    }
    const actionNames = new Set((await storage.getReductionActions(project.id)).map(a => a.name.toLowerCase()));
    for (const a of pl.reductionActions) {
      if (actionNames.has(a.name.toLowerCase())) continue;
      await storage.createReductionAction({ projectId: project.id, name: a.name, category: a.category, scope: a.scope, abatementT: 0, lifetimeYears: a.lifetimeYears ?? null, status: "idea", notes: a.notes ?? "From template: size the abatement for this client." });
      counts.reductionActions++;
    }
    const settings: Record<string, unknown> = {};
    if (!project.consolidationApproach && pl.settings.consolidationApproach) settings.consolidationApproach = pl.settings.consolidationApproach;
    if (Object.keys(settings).length) { await storage.updateProject(project.id, settings as any, orgId); counts.settings = Object.keys(settings).length; }
    await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "apply_template", entityType: "project", entityId: project.id, userId, newValue: { templateId, counts }, notes: `Applied template "${builtin?.name ?? saved!.name}": ${counts.boundary} boundary decisions, ${counts.dataTasks} data requests, ${counts.reductionActions} reduction actions` });
    res.json(counts);
  });

  // ── Data collection tasks with automatic reminders ──────────────────────────
  const taskLink = (t: DataTask, req?: Request) => `${req ? getAppUrl(req) : (process.env.APP_URL || "").replace(/\/$/, "")}/respond/${t.token}`;
  const taskView = (t: DataTask, req: Request) => {
    const last = t.lastRemindedAt?.getTime() ?? t.createdAt?.getTime() ?? 0;
    const next = t.status === "open" && t.assigneeEmail ? reminderSchedule(t).find(x => x > last) ?? null : null;
    return { ...t, link: taskLink(t, req), nextReminderAt: next ? new Date(next).toISOString() : null, overdue: t.status === "open" && !!t.dueDate && t.dueDate.getTime() < Date.now() };
  };
  async function sendTaskEmail(t: DataTask, kind: Parameters<typeof sendDataTaskEmail>[0]["kind"], url: string) {
    if (!t.assigneeEmail) return false;
    const [org, project] = await Promise.all([storage.getOrganization(t.organizationId), storage.getProject(t.projectId, t.organizationId)]);
    return sendDataTaskEmail({
      to: t.assigneeEmail, kind, requester: org?.firmName || org?.name || "Your sustainability team", assigneeName: t.assigneeName,
      title: t.title, details: t.details, projectName: project?.name ?? "carbon", url, dueDate: t.dueDate,
    });
  }

  app.get("/api/projects/:id/data-tasks", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const order: Record<string, number> = { submitted: 0, open: 1, done: 2, cancelled: 3 };
    const rows = (await storage.getDataTasks(project.id)).sort((a, b) =>
      (order[a.status] ?? 9) - (order[b.status] ?? 9) || (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity));
    res.json(rows.map(t => taskView(t, req)));
  });

  app.post("/api/projects/:id/data-tasks", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const parsed = insertDataTaskSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const created = await storage.createDataTask({ ...parsed.data, organizationId: orgId, projectId: project.id, token: randomBytes(32).toString("hex"), createdBy: (req.user as any)?.id });
    const emailed = await sendTaskEmail(created, "assigned", taskLink(created, req));
    await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "create_data_task", entityType: "data_task", entityId: created.id, userId: (req.user as any)?.id, notes: `Requested "${created.title}"${created.assigneeName ? ` from ${created.assigneeName}` : ""}${emailed ? " by email" : ""}` });
    res.status(201).json({ ...taskView(created, req), emailed });
  });

  app.patch("/api/data-tasks/:id", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const task = await storage.getDataTask(p(req.params.id), orgId);
    if (!task) return res.status(404).json({ message: "Task not found" });
    const parsed = z.object({ status: z.enum(["open", "done", "cancelled"]) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const updated = await storage.updateDataTask(task.id, { status: parsed.data.status, completedAt: parsed.data.status === "done" ? new Date() : null });
    await storage.createAuditLog({ organizationId: orgId, projectId: task.projectId, action: "update_data_task", entityType: "data_task", entityId: task.id, userId: (req.user as any)?.id, previousValue: { status: task.status }, newValue: { status: parsed.data.status }, notes: `Data request "${task.title}" marked ${parsed.data.status}` });
    res.json(taskView(updated!, req));
  });

  app.post("/api/data-tasks/:id/remind", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const task = await storage.getDataTask(p(req.params.id), orgId);
    if (!task) return res.status(404).json({ message: "Task not found" });
    if (task.status !== "open" || !task.assigneeEmail) return res.status(400).json({ message: "Only open tasks with an email address can be reminded." });
    if (task.lastRemindedAt && Date.now() - task.lastRemindedAt.getTime() < 3_600_000) return res.status(429).json({ message: "A reminder went out within the last hour." });
    const overdue = task.dueDate && task.dueDate.getTime() < Date.now();
    const sent = await sendTaskEmail(task, overdue ? "overdue" : "nudge", taskLink(task, req));
    if (!sent) return res.status(503).json({ message: "Email delivery is not configured or failed." });
    const updated = await storage.updateDataTask(task.id, { reminderCount: task.reminderCount + 1, lastRemindedAt: new Date() });
    res.json(taskView(updated!, req));
  });

  app.get("/api/public/data-tasks/:token", supplierPublicLimit, async (req, res) => {
    const task = await storage.getDataTaskByToken(p(req.params.token));
    if (!task || task.status === "cancelled") return res.status(404).json({ message: "This request link is not valid." });
    const [org, project] = await Promise.all([storage.getOrganization(task.organizationId), storage.getProject(task.projectId, task.organizationId)]);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      title: task.title, details: task.details, assigneeName: task.assigneeName, dueDate: task.dueDate, status: task.status,
      response: task.response, requester: org?.firmName || org?.name || "Your sustainability team", projectName: project?.name ?? null,
    });
  });

  app.post("/api/public/data-tasks/:token", supplierPublicLimit, async (req, res) => {
    const task = await storage.getDataTaskByToken(p(req.params.token));
    if (!task || task.status === "cancelled") return res.status(404).json({ message: "This request link is not valid." });
    if (task.status === "done") return res.status(409).json({ message: "This request is already complete. Contact the requester to change it." });
    const parsed = dataTaskResponseSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const response = { ...parsed.data, submittedAt: new Date().toISOString() };
    await storage.updateDataTask(task.id, { status: "submitted", response });
    await storage.createAuditLog({ organizationId: task.organizationId, projectId: task.projectId, action: "data_task_response", entityType: "data_task", entityId: task.id, newValue: response, notes: `${parsed.data.name || task.assigneeName || "Assignee"} answered "${task.title}"` });
    res.json({ status: "submitted" });
  });

  // Daily reminder sweep. Vercel Cron calls this with "Authorization: Bearer $CRON_SECRET".
  async function runReminderSweep(now = Date.now()) {
    let sent = 0, checked = 0;
    for (const task of await storage.getOpenDataTasksWithEmail()) {
      checked++;
      const kind = reminderDue(task, now);
      if (!kind) continue;
      if (await sendTaskEmail(task, kind, taskLink(task))) {
        await storage.updateDataTask(task.id, { reminderCount: task.reminderCount + 1, lastRemindedAt: new Date(now) });
        sent++;
      }
    }
    return { checked, sent };
  }
  app.get("/api/cron/reminders", async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ message: "CRON_SECRET is not set." });
    const given = req.get("authorization") ?? "";
    const expected = `Bearer ${secret}`;
    if (given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return res.status(401).json({ message: "Unauthorized" });
    res.json(await runReminderSweep());
  });

  // ── Client share links (read-only summary of one inventory) ─────────────────
  const shareLink = (r: ProjectShare, req: Request) => `${getAppUrl(req)}/share/${r.token}`;
  const shareState = (r: ProjectShare) => r.revokedAt ? "revoked" : r.expiresAt && r.expiresAt.getTime() < Date.now() ? "expired" : "active";

  app.get("/api/projects/:id/shares", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const rows = (await storage.getProjectShares(project.id)).sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    res.json(rows.map(r => ({ ...r, link: shareLink(r, req), state: shareState(r) })));
  });

  app.post("/api/projects/:id/shares", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const parsed = insertProjectShareSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const created = await storage.createProjectShare({
      organizationId: orgId, projectId: project.id, token: randomBytes(32).toString("hex"),
      label: parsed.data.label || null,
      expiresAt: parsed.data.expiresInDays ? new Date(Date.now() + parsed.data.expiresInDays * 86_400_000) : null,
      createdBy: (req.user as any)?.id,
    });
    await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "create_share_link", entityType: "project_share", entityId: created.id, userId: (req.user as any)?.id, notes: `Created a read-only client link${created.label ? ` (${created.label})` : ""}${created.expiresAt ? `, expires ${created.expiresAt.toISOString().slice(0, 10)}` : ""}` });
    res.status(201).json({ ...created, link: shareLink(created, req), state: shareState(created) });
  });

  app.post("/api/shares/:id/revoke", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const row = await storage.getProjectShare(p(req.params.id), orgId);
    if (!row) return res.status(404).json({ message: "Link not found" });
    const updated = await storage.updateProjectShare(row.id, { revokedAt: row.revokedAt ?? new Date() });
    await storage.createAuditLog({ organizationId: orgId, projectId: row.projectId, action: "revoke_share_link", entityType: "project_share", entityId: row.id, userId: (req.user as any)?.id, notes: "Revoked a read-only client link" });
    res.json({ ...updated!, link: shareLink(updated!, req), state: shareState(updated!) });
  });

  async function activeShare(token: string) {
    const share = await storage.getProjectShareByToken(token);
    if (!share) return { error: 404, message: "This link is not valid." } as const;
    const state = shareState(share);
    if (state !== "active") return { error: 410, message: state === "revoked" ? "This link has been turned off. Ask your consultant for a new one." : "This link has expired. Ask your consultant for a new one." } as const;
    return { share } as const;
  }

  // ── Client portal ───────────────────────────────────────────────────────────
  function portalScope(req: Request) {
    const u = req.user as any;
    return u?.role === "client" && u.portalClientId && u.organizationId ? { orgId: u.organizationId as string, clientId: u.portalClientId as string } : null;
  }

  app.get("/api/portal", requireAuth, async (req, res) => {
    const scope = portalScope(req);
    if (!scope) return res.status(403).json({ message: "Not a portal account" });
    const [org, client, projectList] = await Promise.all([storage.getOrganization(scope.orgId), storage.getClient(scope.clientId, scope.orgId), storage.getProjects(scope.orgId)]);
    if (!client) return res.status(403).json({ message: "This portal is no longer available." });
    const mine = projectList.filter(pr => pr.clientId === scope.clientId).sort((a, b) => String(b.reportingPeriodEnd).localeCompare(String(a.reportingPeriodEnd)));
    const inventories = await Promise.all(mine.map(async pr => {
      const data = await disclosureData(pr.id, scope.orgId);
      return { id: pr.id, name: pr.name, periodStart: pr.reportingPeriodStart, periodEnd: pr.reportingPeriodEnd, signedOff: !!pr.lockedAt, totalMarketT: data?.summary.totalMarketT ?? 0, scope1T: data?.summary.scope1T ?? 0, scope2MarketT: data?.summary.scope2.marketT ?? 0, scope3T: data?.summary.scope3T ?? 0, entryCount: data?.summary.entryCount ?? 0 };
    }));
    const tasks = (await Promise.all(mine.map(pr => storage.getDataTasks(pr.id)))).flat()
      .filter(t => t.status === "open")
      .map(t => ({ id: t.id, title: t.title, details: t.details, dueDate: t.dueDate, projectName: mine.find(pr => pr.id === t.projectId)?.name ?? "", link: `/respond/${t.token}` }));
    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      client: { name: client.name },
      brand: { name: org?.firmName || org?.name || "Your consultant", color: org?.brandColor ?? null, whiteLabel: !!org?.whiteLabel, hasLogo: !!org?.logoUrl },
      inventories, tasks,
    });
  });

  async function portalProject(req: Request) {
    const scope = portalScope(req);
    if (!scope) return null;
    const project = await storage.getProject(p(req.params.id), scope.orgId);
    return project && project.clientId === scope.clientId ? { project, ...scope } : null;
  }

  app.get("/api/portal/projects/:id", requireAuth, async (req, res) => {
    const found = await portalProject(req);
    if (!found) return res.status(404).json({ message: "Inventory not found" });
    const view = await inventoryView(found.project.id, found.orgId);
    if (!view) return res.status(404).json({ message: "Inventory not found" });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(view);
  });

  app.get("/api/portal/projects/:id/disclosures.pdf", requireAuth, async (req, res) => {
    const found = await portalProject(req);
    if (!found) return res.status(404).json({ message: "Inventory not found" });
    try {
      const data = await disclosureData(found.project.id, found.orgId);
      if (!data) return res.status(404).json({ message: "Inventory not found" });
      const key = typeof req.query.framework === "string" ? req.query.framework : "";
      const selected = key ? data.frameworks.filter(f => f.key === key) : data.frameworks;
      if (!selected.length) return res.status(404).json({ message: "Unknown framework" });
      const [org, client] = await Promise.all([storage.getOrganization(found.orgId), storage.getClient(found.clientId, found.orgId)]);
      let logo: { data: Buffer; type: string } | undefined;
      if (org?.logoUrl) { try { logo = await logoStorage.read(found.orgId, org.logoUrl); } catch { logo = undefined; } }
      const pdf = await generateDisclosurePdf({
        summary: data.summary, frameworks: selected, inventoryName: data.project.name, clientName: client?.name ?? null,
        quality: data.quality.score != null ? { score: data.quality.score, grade: data.quality.grade } : null,
        boundaryLines: boundaryReportLines(data.project.inventoryBoundary),
        uncertainty: data.uncertainty.pct != null ? { pct: data.uncertainty.pct, rating: data.uncertainty.rating!, lowT: data.uncertainty.lowT, highT: data.uncertainty.highT } : null,
        signedOffAt: data.project.lockedAt ?? null,
        brand: { name: org?.firmName || org?.name || "Headwaters", color: org?.brandColor, whiteLabel: !!org?.whiteLabel, logo },
      });
      const safeName = data.project.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "inventory";
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}-${key || "all-frameworks"}-disclosure.pdf"`);
      res.send(Buffer.from(pdf));
    } catch (err) {
      console.error(`[portal disclosures.pdf] failed for project ${req.params.id}:`, err);
      if (!res.headersSent) res.status(500).json({ message: "Could not generate the disclosure PDF. Please try again." });
    }
  });

  app.get("/api/portal/logo", requireAuth, async (req, res) => {
    const scope = portalScope(req);
    if (!scope) return res.status(404).end();
    const org = await storage.getOrganization(scope.orgId);
    if (!org?.logoUrl) return res.status(404).end();
    try {
      const image = await logoStorage.read(org.id, org.logoUrl);
      res.setHeader("Cache-Control", "private, max-age=300");
      res.type(image.type === "jpg" ? "image/jpeg" : `image/${image.type}`).send(image.data);
    } catch { res.status(404).end(); }
  });

  // Consultant side: invite client contacts and manage their access.
  app.get("/api/clients/:id/portal-users", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const client = await storage.getClient(p(req.params.id), orgId);
    if (!client) return res.status(404).json({ message: "Client not found" });
    const [usersList, invites] = await Promise.all([storage.getPortalUsers(orgId, client.id), storage.getOrgInvitations(orgId)]);
    res.json({
      users: usersList.map(u => ({ id: u.id, username: u.username, email: u.email })),
      pending: invites.filter(i => i.role === "client" && i.clientId === client.id && !i.acceptedAt && new Date() < i.expiresAt).map(i => ({ id: i.id, email: i.email, expiresAt: i.expiresAt })),
    });
  });

  app.post("/api/clients/:id/portal-invite", requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const client = await storage.getClient(p(req.params.id), orgId);
    if (!client) return res.status(404).json({ message: "Client not found" });
    const parsed = z.object({ email: z.string().trim().toLowerCase().email().max(320) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const token = randomBytes(32).toString("hex");
    const invitation = await storage.createInvitation({ organizationId: orgId, email: parsed.data.email, role: "client", clientId: client.id, token, invitedBy: (req.user as any)?.id, expiresAt: new Date(Date.now() + 14 * 86_400_000) } as any);
    const url = `${getAppUrl(req)}/register?invite=${token}`;
    const org = await storage.getOrganization(orgId);
    const emailed = await sendPortalInviteEmail({ to: parsed.data.email, firm: org?.firmName || org?.name || "Your consultant", clientName: client.name, url });
    await storage.createAuditLog({ organizationId: orgId, action: "portal_invite", entityType: "client", entityId: client.id, userId: (req.user as any)?.id, notes: `Invited ${parsed.data.email} to the ${client.name} portal${emailed ? " by email" : ""}` });
    res.status(201).json({ id: invitation.id, email: parsed.data.email, inviteUrl: url, emailed });
  });

  app.delete("/api/clients/:id/portal-users/:userId", requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const client = await storage.getClient(p(req.params.id), orgId);
    if (!client) return res.status(404).json({ message: "Client not found" });
    const target = (await storage.getPortalUsers(orgId, client.id)).find(u => u.id === p(req.params.userId));
    if (!target) return res.status(404).json({ message: "Portal user not found" });
    await storage.removeOrgMember(target.id, orgId);
    await storage.createAuditLog({ organizationId: orgId, action: "portal_revoke", entityType: "client", entityId: client.id, userId: (req.user as any)?.id, notes: `Removed ${target.email ?? target.username} from the ${client.name} portal` });
    res.status(204).send();
  });

  // Read-only inventory summary shared by client links and the client portal. No evidence, notes or audit data.
  async function inventoryView(projectId: string, orgId: string) {
    const data = await disclosureData(projectId, orgId);
    if (!data) return null;
    const { project, summary, frameworks, quality, uncertainty } = data;
    const [org, client, entries] = await Promise.all([
      storage.getOrganization(orgId),
      project.clientId ? storage.getClient(project.clientId, orgId) : Promise.resolve(undefined),
      storage.getEmissionEntriesByProject(project.id, orgId),
    ]);
    // Year-over-year headline against the same client's previous inventory, when one exists.
    let yoy: { previousYear: string; deltaT: number; deltaPct: number | null } | null = null;
    const prior = (await storage.getProjects(orgId))
      .filter(x => x.id !== project.id && x.clientId === project.clientId && String(x.reportingPeriodEnd) < String(project.reportingPeriodStart))
      .sort((a, b) => String(b.reportingPeriodEnd).localeCompare(String(a.reportingPeriodEnd)))[0];
    if (prior) {
      const c = compareInventories((await storage.getEmissionEntriesByProject(prior.id, orgId)) as any, entries as any);
      yoy = { previousYear: String(prior.reportingPeriodEnd).slice(0, 4), deltaT: c.deltaT, deltaPct: c.deltaPct };
    }
    return {
      inventory: {
        name: project.name, client: client?.name ?? null, periodStart: project.reportingPeriodStart, periodEnd: project.reportingPeriodEnd,
        baseYear: project.baselineYear, location: summary.location, consolidationApproach: summary.consolidationApproach,
        signedOff: !!project.lockedAt, signedOffAt: project.lockedAt,
      },
      totals: { scope1T: summary.scope1T, scope2LocationT: summary.scope2.locationT, scope2MarketT: summary.scope2.marketT, scope3T: summary.scope3T, totalLocationT: summary.totalLocationT, totalMarketT: summary.totalMarketT },
      scope3ByCategory: summary.scope3ByCategory.filter(c => c.tco2e > 0),
      topSources: [...entries].sort((a, b) => (b.totalCo2e ?? 0) - (a.totalCo2e ?? 0)).slice(0, 8)
        .map(e => ({ description: e.description, scope: e.scope, tco2e: (e.totalCo2e ?? 0) / 1000 })),
      intensity: summary.intensity,
      quality: quality.score != null ? { score: quality.score, grade: quality.grade } : null,
      verifiedShare: summary.verifiedShare,
      uncertainty: uncertainty.pct != null ? { pct: uncertainty.pct, rating: uncertainty.rating, lowT: uncertainty.lowT, highT: uncertainty.highT } : null,
      readiness: frameworks.map(f => ({ key: f.key, name: f.name, readiness: f.readiness })),
      yoy,
      brand: { name: org?.firmName || org?.name || "Your consultant", color: org?.brandColor ?? null, whiteLabel: !!org?.whiteLabel, hasLogo: !!org?.logoUrl },
      generatedAt: new Date().toISOString(),
    };
  }

  app.get("/api/public/shares/:token", supplierPublicLimit, async (req, res) => {
    const found = await activeShare(p(req.params.token));
    if ("error" in found) return res.status(found.error!).json({ message: found.message });
    const { share } = found;
    const view = await inventoryView(share.projectId, share.organizationId);
    if (!view) return res.status(404).json({ message: "This link is not valid." });
    await storage.updateProjectShare(share.id, { viewCount: (share.viewCount ?? 0) + 1, lastViewedAt: new Date() });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(view);
  });

  app.get("/api/public/shares/:token/logo", supplierPublicLimit, async (req, res) => {
    const found = await activeShare(p(req.params.token));
    if ("error" in found) return res.status(404).end();
    const org = await storage.getOrganization(found.share.organizationId);
    if (!org?.logoUrl) return res.status(404).end();
    try {
      const image = await logoStorage.read(org.id, org.logoUrl);
      res.setHeader("Cache-Control", "private, max-age=300");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.type(image.type === "jpg" ? "image/jpeg" : `image/${image.type}`).send(image.data);
    } catch {
      res.status(404).end();
    }
  });

  // ── Supplier data requests ────────────────────────────────────────────────
  const publicSupplierView = (r: SupplierRequest) => ({ id: r.id, supplierName: r.supplierName, status: r.status, respondedAt: r.respondedAt, response: r.response });
  const requestView = (r: SupplierRequest, req: Request) => {
    const response = r.response ? supplierResponseSchema.safeParse(r.response) : null;
    return {
      ...r,
      link: `${getAppUrl(req)}/supplier/${r.token}`,
      allocation: response?.success ? allocateSupplierEmissions(response.data, r.spend, r.spendCurrency) : null,
    };
  };

  app.get("/api/projects/:id/supplier-requests", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const rows = await storage.getSupplierRequests(project.id);
    rows.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    res.json(rows.map((r) => requestView(r, req)));
  });

  app.post("/api/projects/:id/supplier-requests", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const parsed = insertSupplierRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    if (parsed.data.replacesEntryId) {
      const entry = await storage.getEmissionEntry(parsed.data.replacesEntryId, orgId);
      if (!entry || entry.projectId !== project.id) return res.status(400).json({ message: "The entry to replace is not in this project." });
    }
    const created = await storage.createSupplierRequest({
      ...parsed.data, organizationId: orgId, projectId: project.id, token: randomBytes(32).toString("hex"), createdBy: (req.user as any)?.id,
    });
    const view = requestView(created, req);
    let emailed = false;
    if (created.supplierEmail) {
      const org = await storage.getOrganization(orgId);
      emailed = await sendSupplierRequestEmail({
        to: created.supplierEmail, requester: org?.firmName || org?.name || "A customer", supplierName: created.supplierName,
        url: view.link, message: created.message, dueDate: created.dueDate,
      });
    }
    await storage.createAuditLog({
      organizationId: orgId, projectId: project.id, action: "create_supplier_request", entityType: "supplier_request",
      entityId: created.id, userId: (req.user as any)?.id, notes: `Requested emissions data from ${created.supplierName}${emailed ? " by email" : ""}`,
    });
    res.status(201).json({ ...view, emailed });
  });

  app.post("/api/supplier-requests/:id/cancel", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const row = await storage.getSupplierRequest(p(req.params.id), orgId);
    if (!row) return res.status(404).json({ message: "Request not found" });
    if (row.status === "applied") return res.status(409).json({ message: "This response is already in the inventory." });
    const updated = await storage.updateSupplierRequest(row.id, { status: "cancelled" });
    res.json(requestView(updated!, req));
  });

  // Turn a supplier's answer into a Scope 3 entry, replacing the spend estimate if one was linked.
  app.post("/api/supplier-requests/:id/apply", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const row = await storage.getSupplierRequest(p(req.params.id), orgId);
    if (!row) return res.status(404).json({ message: "Request not found" });
    if (row.status !== "responded") return res.status(409).json({ message: row.status === "applied" ? "Already applied." : "The supplier has not responded yet." });
    if (await isProjectLocked(row.projectId, orgId)) return res.status(409).json({ message: LOCKED_MESSAGE });
    const response = supplierResponseSchema.safeParse(row.response);
    if (!response.success) return res.status(400).json({ message: "The stored response is incomplete." });
    const allocation = allocateSupplierEmissions(response.data, row.spend, row.spendCurrency);
    if (allocation.tco2e == null) return res.status(400).json({ message: allocation.explanation });

    const userId = (req.user as any)?.id;
    const r = response.data;
    const calc = calculateDirectCo2e(allocation.tco2e, "tCO2e", `Supplier-specific data from ${r.companyName} (${r.reportingYear})`);
    const entry = await storage.createEmissionEntry({
      projectId: row.projectId,
      scope: 3,
      scopeCategory: row.scopeCategory,
      description: `${row.supplierName} (supplier-specific)`,
      activityData: allocation.tco2e,
      activityUnit: "tCO2e",
      customFactorSource: `Supplier response, ${r.methodology === "ghg_protocol" ? "GHG Protocol" : r.methodology === "iso_14064" ? "ISO 14064" : "other method"}${r.thirdPartyVerified ? `, verified${r.verifier ? ` by ${r.verifier}` : ""}` : ", unverified"}`,
      co2Emissions: calc.co2_kg, ch4Emissions: calc.ch4_kg, n2oEmissions: calc.n2o_kg, totalCo2e: calc.co2e_kg,
      dataQuality: r.thirdPartyVerified ? "measured" : "calculated",
      evidenceReference: `Supplier data request ${row.id} (responded ${row.respondedAt?.toISOString().slice(0, 10) ?? ""})`,
      notes: `${allocation.explanation}${allocation.warnings.length ? ` Notes: ${allocation.warnings.join(" ")}` : ""}`,
      calculationMethod: `Supplier-specific method: ${allocation.method === "supplier_allocated" ? "allocation provided by the supplier" : "supplier emissions allocated by revenue share"}`,
      verificationStatus: "unverified",
      methodologyReference: "GHG Protocol Scope 3 Standard, supplier-specific method",
      gwpSource: calc.gwpUsed,
    } as any);
    await storage.createAuditLog({
      organizationId: orgId, projectId: row.projectId, action: "create_emission_entry", entityType: "emission_entry",
      entityId: entry.id, newValue: entry, userId, notes: `Applied supplier data from ${row.supplierName}: ${allocation.explanation}`,
    });

    let replaced: string | null = null;
    if (row.replacesEntryId) {
      const old = await storage.getEmissionEntry(row.replacesEntryId, orgId);
      if (old && old.projectId === row.projectId) {
        await storage.deleteEmissionEntry(old.id);
        replaced = old.id;
        await storage.createAuditLog({
          organizationId: orgId, projectId: row.projectId, action: "delete_emission_entry", entityType: "emission_entry",
          entityId: old.id, previousValue: old, userId, notes: `Replaced spend-based estimate with supplier-specific data from ${row.supplierName}`,
        });
      }
    }
    const updated = await storage.updateSupplierRequest(row.id, { status: "applied", appliedEntryId: entry.id });
    res.json({ request: requestView(updated!, req), entryId: entry.id, replacedEntryId: replaced });
  });

  // ── Connected data feeds (ingestion API) ────────────────────────────────────
  const ingestView = (src: any, req: Request) => ({ id: src.id, name: src.name, kind: src.kind, active: src.active, lastReceivedAt: src.lastReceivedAt, recordCount: src.recordCount, token: src.token, url: `${getAppUrl(req)}/api/ingest/${src.token}` });

  app.get("/api/projects/:id/ingestion-sources", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const rows = await storage.getIngestionSources(project.id);
    res.json(rows.map(r => ingestView(r, req)));
  });

  app.post("/api/projects/:id/ingestion-sources", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const parsed = z.object({ name: z.string().trim().min(1).max(120) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const created = await storage.createIngestionSource({ organizationId: orgId, projectId: project.id, name: parsed.data.name, token: randomBytes(32).toString("hex"), createdBy: (req.user as any)?.id });
    res.status(201).json(ingestView(created, req));
  });

  app.delete("/api/ingestion-sources/:id", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    if (!await storage.deleteIngestionSource(p(req.params.id), orgId)) return res.status(404).json({ message: "Source not found" });
    res.status(204).send();
  });

  // Public: an external system pushes activity rows using the source token.
  const ingestLimit = process.env.NODE_ENV === "test" ? ((_q: Request, _r: Response, n: () => void) => n()) : createRateLimiter(120, 60 * 1000);
  app.post("/api/ingest/:token", ingestLimit, async (req, res) => {
    const src = await storage.getIngestionSourceByToken(p(req.params.token));
    if (!src || !src.active) return res.status(404).json({ message: "Unknown or inactive ingestion token." });
    const orgId = src.organizationId;
    if (await isProjectLocked(src.projectId, orgId)) return res.status(409).json({ message: "The inventory is signed off and locked." });
    const rowSchema = z.object({
      description: z.string().trim().min(1).max(300),
      scope: z.coerce.number().int().min(1).max(3),
      scopeCategory: z.string().max(64).optional(),
      activityData: z.coerce.number().finite().optional(),
      activityUnit: z.string().max(40).optional(),
      emissionFactorId: z.string().max(80).optional(),
      directCo2e: z.coerce.number().finite().optional(),
      directCo2eUnit: z.enum(["kgCO2e", "tCO2e"]).optional(),
      customFactorSource: z.string().max(200).optional(),
      evidenceReference: z.string().max(200).optional(),
      dataQuality: z.string().max(32).optional(),
    });
    const parsed = z.object({ rows: z.array(rowSchema).min(1).max(500) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    let imported = 0;
    const errors: { row: number; message: string }[] = [];
    for (let i = 0; i < parsed.data.rows.length; i++) {
      const row = parsed.data.rows[i];
      try {
        let calc: EmissionCalculationResult = { co2_kg: 0, ch4_kg: 0, n2o_kg: 0, co2e_kg: 0, calcMethod: "", methodologyRef: "", gwpUsed: "AR6" };
        if (row.emissionFactorId) {
          const ef = await storage.getEmissionFactor(row.emissionFactorId);
          if (!ef || (ef.organizationId && ef.organizationId !== orgId)) throw new Error("Emission factor not found in your library.");
          if (row.activityData == null) throw new Error("activityData is required with emissionFactorId.");
          calc = calculateWithEmissionFactor(row.activityData, row.activityUnit || "", ef as any);
        } else if (row.directCo2e != null) {
          calc = calculateDirectCo2e(row.directCo2e, row.directCo2eUnit === "tCO2e" ? "tCO2e" : "kgCO2e", row.customFactorSource || src.name);
        } else {
          throw new Error("Provide emissionFactorId with activityData, or directCo2e.");
        }
        await storage.createEmissionEntry({
          projectId: src.projectId, scope: row.scope, scopeCategory: row.scopeCategory || (row.scope === 3 ? "cat1_purchased_goods" : row.scope === 2 ? "purchased_electricity" : "stationary_combustion"),
          description: row.description, activityData: row.activityData ?? calc.co2e_kg, activityUnit: row.activityUnit || (row.emissionFactorId ? "" : "kgCO2e"),
          emissionFactorId: row.emissionFactorId, customFactorSource: row.emissionFactorId ? undefined : (row.customFactorSource || src.name),
          co2Emissions: calc.co2_kg, ch4Emissions: calc.ch4_kg, n2oEmissions: calc.n2o_kg, totalCo2e: calc.co2e_kg,
          dataQuality: row.dataQuality || "measured", evidenceReference: row.evidenceReference || `Feed: ${src.name}`,
          calculationMethod: calc.calcMethod, factorSnapshot: (calc as any).factorSnapshot, verificationStatus: "unverified", gwpSource: calc.gwpUsed,
        } as any);
        imported++;
      } catch (err: any) {
        errors.push({ row: i + 1, message: err.message || "error" });
      }
    }
    await storage.updateIngestionSource(src.id, { lastReceivedAt: new Date(), recordCount: src.recordCount + imported });
    if (imported > 0) await storage.createAuditLog({ organizationId: orgId, projectId: src.projectId, action: "ingest_feed", entityType: "ingestion_source", entityId: src.id, notes: `Feed "${src.name}" imported ${imported} entries${errors.length ? `, ${errors.length} errors` : ""}` });
    res.status(imported > 0 ? 200 : 400).json({ imported, errors });
  });

  // ── Anonymous industry benchmarking ─────────────────────────────────────────
  async function contributeBenchmarkSample(project: any, data: { summary: any }, orgId: string) {
    const org = await storage.getOrganization(orgId);
    if (!org || org.contributeBenchmarks === false) return;
    const s = data.summary;
    const total = s.totalMarketT;
    if (!(total > 0)) return;
    const client = project.clientId ? await storage.getClient(project.clientId, orgId) : undefined;
    const industry = classifyIndustry(client?.industry);
    try {
      await storage.upsertBenchmarkSample({
        projectId: project.id, organizationId: orgId, industry,
        periodEndYear: Number(String(project.reportingPeriodEnd).slice(0, 4)) || null,
        revenueCurrency: s.intensity.perRevenue ? (project.revenueCurrency || "USD") : null,
        perRevenueM: s.intensity.perRevenue?.market ?? null,
        perEmployee: s.intensity.perEmployee?.market ?? null,
        totalMarketT: total,
        scope1Share: total ? s.scope1T / total : null,
        scope2Share: total ? s.scope2.marketT / total : null,
        scope3Share: total ? s.scope3T / total : null,
      });
    } catch { /* best effort; benchmarking never blocks sign-off */ }
  }

  app.patch("/api/organizations/benchmark-settings", requireAuth, requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const parsed = z.object({ contributeBenchmarks: z.boolean() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const updated = await storage.updateOrganization(orgId, { contributeBenchmarks: parsed.data.contributeBenchmarks });
    res.json({ contributeBenchmarks: updated.contributeBenchmarks });
  });

  app.get("/api/projects/:id/benchmark", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const data = await disclosureData(p(req.params.id), orgId);
    if (!data) return res.status(403).json({ message: "Access denied" });
    const project = data.project;
    const client = project.clientId ? await storage.getClient(project.clientId, orgId) : undefined;
    const industry = classifyIndustry(client?.industry);
    const self = {
      perRevenueM: data.summary.intensity.perRevenue?.market ?? null,
      perEmployee: data.summary.intensity.perEmployee?.market ?? null,
      revenueCurrency: data.summary.intensity.perRevenue ? (project.revenueCurrency || "USD") : null,
    };
    const org = await storage.getOrganization(orgId);
    if (self.perRevenueM == null && self.perEmployee == null) {
      return res.json({ industry, industryLabel: industryLabels[industry], results: [], contributing: org?.contributeBenchmarks !== false, reason: "no_intensity" });
    }
    // Pool = every other inventory's sample in this industry, plus this project's current values once.
    const samples = await storage.getBenchmarkSamplesByIndustry(industry);
    const pool = samples.filter(x => x.projectId !== project.id).map(x => ({ perRevenueM: x.perRevenueM, perEmployee: x.perEmployee, revenueCurrency: x.revenueCurrency }));
    pool.push(self);
    const results = rankBenchmark(self, pool);
    res.json({ industry, industryLabel: industryLabels[industry], results, contributing: org?.contributeBenchmarks !== false });
  });

  // ── Compliance deadlines ────────────────────────────────────────────────────
  app.get("/api/compliance/regulations", requireAuth, (_req, res) => {
    res.json(REGULATIONS.map(r => ({ id: r.id, name: r.name, shortName: r.shortName, jurisdiction: r.jurisdiction, authority: r.authority, summary: r.summary, coverage: r.coverage, frequency: r.frequency, url: r.url })));
  });

  const obligationView = (o: any, projectName?: string, clientName?: string | null) => {
    const reg = regulationById(o.regulationId);
    const u = obligationUrgency(o);
    return { ...o, regulation: reg ? { shortName: reg.shortName, name: reg.name, jurisdiction: reg.jurisdiction, coverage: reg.coverage, url: reg.url } : { shortName: o.regulationId }, urgency: u.urgency, daysLeft: u.daysLeft, projectName, clientName };
  };

  app.get("/api/compliance", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const [obligations, projectList, clientList] = await Promise.all([storage.getComplianceObligations(orgId), storage.getProjects(orgId), storage.getClients(orgId)]);
    const projById = new Map(projectList.map(pr => [pr.id, pr]));
    const clientById = new Map(clientList.map(c => [c.id, c.name]));
    const rows = obligations.map(o => {
      const pr = projById.get(o.projectId);
      return obligationView(o, pr?.name, pr?.clientId ? clientById.get(pr.clientId) ?? null : null);
    }).sort((a, b) => {
      const rank = (x: any) => x.urgency === "overdue" ? 0 : x.urgency === "due_soon" ? 1 : x.urgency === "upcoming" ? 2 : 3;
      return rank(a) - rank(b) || (new Date(a.dueDate ?? "9999").getTime()) - (new Date(b.dueDate ?? "9999").getTime());
    });
    res.json({ obligations: rows, counts: { overdue: rows.filter(r => r.urgency === "overdue").length, dueSoon: rows.filter(r => r.urgency === "due_soon").length } });
  });

  app.get("/api/projects/:id/obligations", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const rows = (await storage.getComplianceObligationsByProject(project.id)).map(o => obligationView(o, project.name));
    res.json(rows);
  });

  app.post("/api/projects/:id/obligations", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const parsed = z.object({
      regulationId: z.string().refine(id => !!regulationById(id), "Unknown regulation"),
      reportingYear: z.coerce.number().int().min(2000).max(2100).optional(),
      dueDate: z.coerce.date().optional().or(z.literal("")).transform(v => (v === "" ? undefined : v)),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const reg = regulationById(parsed.data.regulationId)!;
    const reportingYear = parsed.data.reportingYear ?? (Number(String(project.reportingPeriodEnd).slice(0, 4)) || new Date().getUTCFullYear());
    const existing = (await storage.getComplianceObligationsByProject(project.id)).find(o => o.regulationId === reg.id && o.reportingYear === reportingYear);
    if (existing) return res.status(409).json({ message: `${reg.shortName} is already tracked for ${reportingYear}.` });
    const dueDate = parsed.data.dueDate ?? suggestDueDate(reg, reportingYear);
    const created = await storage.createComplianceObligation({ organizationId: orgId, projectId: project.id, regulationId: reg.id, reportingYear, dueDate, createdBy: (req.user as any)?.id });
    await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "add_obligation", entityType: "compliance_obligation", entityId: created.id, userId: (req.user as any)?.id, notes: `Tracking ${reg.shortName} for ${reportingYear}, due ${dueDate.toISOString().slice(0,10)}` });
    res.status(201).json(obligationView(created, project.name));
  });

  app.patch("/api/obligations/:id", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const row = await storage.getComplianceObligation(p(req.params.id), orgId);
    if (!row) return res.status(404).json({ message: "Obligation not found" });
    const parsed = z.object({
      status: z.enum(obligationStatuses as unknown as [string, ...string[]]).optional(),
      dueDate: z.coerce.date().optional().or(z.literal("")).transform(v => (v === "" ? undefined : v)),
      notes: z.string().max(2000).optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const fields: any = {};
    if (parsed.data.status !== undefined) { fields.status = parsed.data.status; fields.filedAt = parsed.data.status === "filed" ? new Date() : null; }
    if (parsed.data.dueDate !== undefined) fields.dueDate = parsed.data.dueDate;
    if (parsed.data.notes !== undefined) fields.notes = parsed.data.notes;
    const updated = await storage.updateComplianceObligation(row.id, fields);
    res.json(obligationView(updated));
  });

  app.delete("/api/obligations/:id", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    if (!await storage.deleteComplianceObligation(p(req.params.id), orgId)) return res.status(404).json({ message: "Obligation not found" });
    res.status(204).send();
  });

  // ── Supplier network: reuse a supplier's answer across clients ──────────────
  app.get("/api/supplier-network", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const profiles = await storage.getSupplierProfiles(orgId);
    profiles.sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0));
    res.json({
      suppliers: profiles.map(pf => ({
        id: pf.id, name: pf.name, reportingYear: pf.reportingYear, thirdPartyVerified: pf.thirdPartyVerified,
        timesApplied: pf.timesApplied, updatedAt: pf.updatedAt,
      })),
      totalReuses: profiles.reduce((n, pf) => n + pf.timesApplied, 0),
      networkTotal: await storage.countNetworkSuppliers(),
    });
  });

  // Apply a saved supplier's emissions to a project, allocated by this project's spend.
  app.post("/api/projects/:id/supplier-network/:profileId/apply", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    if (project.lockedAt) return res.status(409).json({ message: LOCKED_MESSAGE });
    const profile = await storage.getSupplierProfile(p(req.params.profileId), orgId);
    if (!profile) return res.status(404).json({ message: "Supplier not found in your network" });
    const body = z.object({
      spend: z.coerce.number().positive().max(1e12).optional().or(z.literal("")).transform(v => (v === "" ? undefined : v)),
      spendCurrency: z.string().trim().length(3).toUpperCase().default("USD"),
      scopeCategory: z.string().regex(/^cat\d{1,2}_[a-z_]+$/).default("cat1_purchased_goods"),
      replacesEntryId: z.string().max(64).optional().or(z.literal("")).transform(v => v || undefined),
    }).safeParse(req.body);
    if (!body.success) return res.status(400).json(formatZodError(body.error));
    const response = supplierResponseSchema.safeParse(profile.response);
    if (!response.success) return res.status(400).json({ message: "The stored supplier response is incomplete." });
    const allocation = allocateSupplierEmissions(response.data, body.data.spend, body.data.spendCurrency);
    if (allocation.tco2e == null) return res.status(400).json({ message: allocation.explanation });

    const userId = (req.user as any)?.id;
    const r = response.data;
    const calc = calculateDirectCo2e(allocation.tco2e, "tCO2e", `Supplier-specific data from ${r.companyName} (${r.reportingYear})`);
    const entry = await storage.createEmissionEntry({
      projectId: project.id, scope: 3, scopeCategory: body.data.scopeCategory,
      description: `${profile.name} (supplier-specific)`, activityData: allocation.tco2e, activityUnit: "tCO2e",
      customFactorSource: `Supplier network: ${r.companyName} ${r.reportingYear}${r.thirdPartyVerified ? ", third-party verified" : ""}`,
      co2Emissions: calc.co2_kg, ch4Emissions: calc.ch4_kg, n2oEmissions: calc.n2o_kg, totalCo2e: calc.co2e_kg,
      dataQuality: r.thirdPartyVerified ? "measured" : "calculated",
      evidenceReference: `Supplier network profile ${profile.id}`,
      notes: `${allocation.explanation}${allocation.warnings.length ? ` Notes: ${allocation.warnings.join(" ")}` : ""} Reused from your supplier network.`,
      calculationMethod: `Supplier-specific method: ${allocation.method === "supplier_allocated" ? "allocation provided by the supplier" : "supplier emissions allocated by revenue share"}`,
      verificationStatus: "unverified", methodologyReference: "GHG Protocol Scope 3 Standard, supplier-specific method", gwpSource: calc.gwpUsed,
    } as any);
    let replaced: string | null = null;
    if (body.data.replacesEntryId) {
      const existing = await storage.getEmissionEntry(body.data.replacesEntryId, orgId);
      if (existing && existing.projectId === project.id) {
        await storage.deleteEmissionEntry(existing.id); replaced = existing.id;
        await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "delete_emission_entry", entityType: "emission_entry", entityId: existing.id, previousValue: existing, userId, notes: `Replaced estimate with supplier-network data from ${profile.name}` });
      }
    }
    await storage.incrementSupplierProfileApplied(profile.id);
    await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "apply_supplier_network", entityType: "emission_entry", entityId: entry.id, newValue: entry, userId, notes: `Applied supplier-network data for ${profile.name}: ${allocation.explanation}` });
    res.json({ entryId: entry.id, replacedEntryId: replaced, tco2e: allocation.tco2e });
  });

  // Search the two-sided network (across all organizations) for a supplier by name.
  app.get("/api/supplier-network/search", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const name = String((req.query.name as string) || "").trim();
    if (name.length < 2) return res.json({ matches: [] });
    const domain = normalizeDomain(String(req.query.domain || ""));
    const found = await storage.findNetworkSuppliersByName(normalizeSupplierName(name));
    const matches = found
      .sort((a, b) => (domain && b.domain === domain ? 1 : 0) - (domain && a.domain === domain ? 1 : 0) || b.timesApplied - a.timesApplied)
      .map(n => {
        const r = supplierResponseSchema.safeParse(n.response);
        return { id: n.id, name: n.displayName, domain: n.domain, reportingYear: n.reportingYear, thirdPartyVerified: n.thirdPartyVerified, timesApplied: n.timesApplied, hasScope3: r.success && r.data.scope3Tco2e != null, isOwn: n.contributedByOrg === orgId };
      });
    res.json({ matches });
  });

  // Apply a network supplier's shared figures to a project, allocated by this project's spend.
  app.post("/api/projects/:id/network-supplier/:networkId/apply", requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    if (project.lockedAt) return res.status(409).json({ message: LOCKED_MESSAGE });
    const net = await storage.getNetworkSupplier(p(req.params.networkId));
    if (!net || net.revokedAt) return res.status(404).json({ message: "This supplier is no longer in the network." });
    const body = z.object({
      spend: z.coerce.number().positive().max(1e12).optional().or(z.literal("")).transform(v => (v === "" ? undefined : v)),
      spendCurrency: z.string().trim().length(3).toUpperCase().default("USD"),
      scopeCategory: z.string().regex(/^cat\d{1,2}_[a-z_]+$/).default("cat1_purchased_goods"),
      replacesEntryId: z.string().max(64).optional().or(z.literal("")).transform(v => v || undefined),
    }).safeParse(req.body);
    if (!body.success) return res.status(400).json(formatZodError(body.error));
    const response = supplierResponseSchema.safeParse(net.response);
    if (!response.success) return res.status(400).json({ message: "The shared supplier data is incomplete." });
    const allocation = allocateSupplierEmissions(response.data, body.data.spend, body.data.spendCurrency);
    if (allocation.tco2e == null) return res.status(400).json({ message: allocation.explanation });
    const userId = (req.user as any)?.id;
    const r = response.data;
    const calc = calculateDirectCo2e(allocation.tco2e, "tCO2e", `Headwaters supplier network: ${r.companyName} (${r.reportingYear})`);
    const entry = await storage.createEmissionEntry({
      projectId: project.id, scope: 3, scopeCategory: body.data.scopeCategory,
      description: `${net.displayName} (supplier-specific)`, activityData: allocation.tco2e, activityUnit: "tCO2e",
      customFactorSource: `Headwaters supplier network: ${r.companyName} ${r.reportingYear}${r.thirdPartyVerified ? ", third-party verified" : ""}`,
      co2Emissions: calc.co2_kg, ch4Emissions: calc.ch4_kg, n2oEmissions: calc.n2o_kg, totalCo2e: calc.co2e_kg,
      dataQuality: r.thirdPartyVerified ? "measured" : "calculated",
      evidenceReference: `Supplier network ${net.id}`,
      notes: `${allocation.explanation}${allocation.warnings.length ? ` Notes: ${allocation.warnings.join(" ")}` : ""} Shared by the supplier through the Headwaters network.`,
      calculationMethod: `Supplier-specific method: ${allocation.method === "supplier_allocated" ? "allocation provided by the supplier" : "supplier emissions allocated by revenue share"}`,
      verificationStatus: "unverified", methodologyReference: "GHG Protocol Scope 3 Standard, supplier-specific method", gwpSource: calc.gwpUsed,
    } as any);
    let replaced: string | null = null;
    if (body.data.replacesEntryId) {
      const existing = await storage.getEmissionEntry(body.data.replacesEntryId, orgId);
      if (existing && existing.projectId === project.id) {
        await storage.deleteEmissionEntry(existing.id); replaced = existing.id;
        await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "delete_emission_entry", entityType: "emission_entry", entityId: existing.id, previousValue: existing, userId, notes: `Replaced estimate with network supplier data from ${net.displayName}` });
      }
    }
    await storage.incrementNetworkSupplierApplied(net.id);
    await storage.createAuditLog({ organizationId: orgId, projectId: project.id, action: "apply_network_supplier", entityType: "emission_entry", entityId: entry.id, newValue: entry, userId, notes: `Applied Headwaters network data for ${net.displayName}: ${allocation.explanation}` });
    res.json({ entryId: entry.id, replacedEntryId: replaced, tco2e: allocation.tco2e });
  });

  // Public: a supplier manages or withdraws what they shared with the network.
  app.get("/api/public/network-supplier/:token", supplierPublicLimit, async (req, res) => {
    const net = await storage.getNetworkSupplierByToken(p(req.params.token));
    if (!net) return res.status(404).json({ message: "This link is not valid." });
    const r = supplierResponseSchema.safeParse(net.response);
    res.json({ displayName: net.displayName, domain: net.domain, reportingYear: net.reportingYear, thirdPartyVerified: net.thirdPartyVerified, timesApplied: net.timesApplied, revoked: !!net.revokedAt, response: r.success ? r.data : null });
  });

  app.post("/api/public/network-supplier/:token/revoke", supplierPublicLimit, async (req, res) => {
    const net = await storage.getNetworkSupplierByToken(p(req.params.token));
    if (!net) return res.status(404).json({ message: "This link is not valid." });
    await storage.updateNetworkSupplier(net.id, { revokedAt: new Date() });
    res.json({ revoked: true });
  });

  app.post("/api/public/network-supplier/:token", supplierPublicLimit, async (req, res) => {
    const net = await storage.getNetworkSupplierByToken(p(req.params.token));
    if (!net) return res.status(404).json({ message: "This link is not valid." });
    const parsed = supplierResponseSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const updated = await storage.updateNetworkSupplier(net.id, { response: parsed.data as Record<string, unknown>, reportingYear: parsed.data.reportingYear, thirdPartyVerified: !!parsed.data.thirdPartyVerified, displayName: parsed.data.companyName || net.displayName, revokedAt: null });
    res.json({ updated: true, displayName: updated!.displayName });
  });

  // Public: the supplier's form. The 64-character token is the only credential.
  app.get("/api/public/supplier-requests/:token", supplierPublicLimit, async (req, res) => {
    const row = await storage.getSupplierRequestByToken(p(req.params.token));
    if (!row || row.status === "cancelled") return res.status(404).json({ message: "This request link is not valid. Ask your customer for a new one." });
    const org = await storage.getOrganization(row.organizationId);
    res.json({
      ...publicSupplierView(row),
      requester: org?.firmName || org?.name || "Your customer",
      message: row.message, dueDate: row.dueDate,
      locked: row.status === "applied",
    });
  });

  app.post("/api/public/supplier-requests/:token", supplierPublicLimit, async (req, res) => {
    const row = await storage.getSupplierRequestByToken(p(req.params.token));
    if (!row || row.status === "cancelled") return res.status(404).json({ message: "This request link is not valid. Ask your customer for a new one." });
    if (row.status === "applied") return res.status(409).json({ message: "Your customer has already used this response. Contact them to change it." });
    const parsed = supplierResponseSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const updated = await storage.updateSupplierRequest(row.id, { status: "responded", response: parsed.data as Record<string, unknown>, respondedAt: new Date() });
    // Save the answer to the organization's supplier network so it can be reused on other clients.
    await storage.upsertSupplierProfile({
      organizationId: row.organizationId, name: parsed.data.companyName || row.supplierName,
      normalizedName: normalizeSupplierName(parsed.data.companyName || row.supplierName),
      reportingYear: parsed.data.reportingYear, response: parsed.data as Record<string, unknown>,
      thirdPartyVerified: !!parsed.data.thirdPartyVerified, sourceRequestId: row.id,
    });
    let networkManageUrl: string | null = null;
    if (parsed.data.shareWithNetwork) {
      // Only the supplier's own company-level figures are shared, never any buyer's spend or allocation.
      const domain = normalizeDomain(parsed.data.companyDomain || "") || normalizeDomain(row.supplierEmail || "");
      const existing = (await storage.findNetworkSuppliersByName(normalizeSupplierName(parsed.data.companyName || row.supplierName))).find(x => (x.domain && domain) ? x.domain === domain : true);
      const net = await storage.upsertNetworkSupplier({
        normalizedName: normalizeSupplierName(parsed.data.companyName || row.supplierName), displayName: parsed.data.companyName || row.supplierName,
        domain: domain || null, matchDomain: domain || null, response: parsed.data as Record<string, unknown>, reportingYear: parsed.data.reportingYear,
        thirdPartyVerified: !!parsed.data.thirdPartyVerified, shareToken: existing?.shareToken || randomBytes(32).toString("hex"), contributedByOrg: row.organizationId,
      });
      networkManageUrl = `${getAppUrl(req)}/supplier-network/${net.shareToken}`;
    }
    await storage.createAuditLog({
      organizationId: row.organizationId, projectId: row.projectId, action: "supplier_response", entityType: "supplier_request",
      entityId: row.id, newValue: parsed.data, notes: `${parsed.data.companyName} responded to the data request${parsed.data.shareWithNetwork ? " and shared with the Headwaters network" : ""}`,
    });
    res.json({ ...publicSupplierView(updated!), sharedWithNetwork: !!parsed.data.shareWithNetwork, networkManageUrl });
  });

  // List ALL emission entries for the current org (used by the dashboard overview).
  app.get("/api/emission-entries", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const entries = await storage.getEmissionEntries(orgId);
    res.json(entries);
  });

  app.post("/api/emission-entries", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const parsed = createEmissionEntryBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json(formatZodError(parsed.error));
      }
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const projectOwned = await assertProjectOwnership(parsed.data.projectId, orgId);
      if (!projectOwned) return res.status(403).json({ message: "Project not found in your organization" });
      if (await isProjectLocked(parsed.data.projectId, orgId)) return res.status(409).json({ message: LOCKED_MESSAGE });

      // Use validated + coerced data from schema parse, not raw req.body
      const data = parsed.data;
      let calc: EmissionCalculationResult = {
        co2_kg: 0, ch4_kg: 0, n2o_kg: 0, co2e_kg: 0,
        calcMethod: "", methodologyRef: "", gwpUsed: "AR5",
      };

      if (data.emissionFactorId) {
        const ef = await storage.getEmissionFactor(data.emissionFactorId);
        if (!ef || (ef.organizationId && ef.organizationId !== orgId)) {
          return res.status(400).json({ message: "Emission factor not found in your factor library." });
        }
        if (ef) {
          calc = calculateWithEmissionFactor(Number(data.activityData), data.activityUnit || "", ef as any);
        }
      } else if (data.directCo2e !== undefined && data.directCo2e !== null && String(data.directCo2e) !== "") {
        const unit = (data.directCo2eUnit === "tCO2e" ? "tCO2e" : "kgCO2e") as "kgCO2e" | "tCO2e";
        calc = calculateDirectCo2e(Number(data.directCo2e), unit, data.customFactorSource);
      } else if (data.totalCo2e !== undefined && data.totalCo2e !== null && String(data.totalCo2e) !== "") {
        calc = calculateDirectCo2e(Number(data.totalCo2e), "kgCO2e", data.customFactorSource);
      } else if (data.customEmissionFactor !== undefined) {
        calc = calculateWithCustomFactor(
          Number(data.activityData), data.activityUnit || "",
          Number(data.customEmissionFactor), data.customFactorSource
        );
      }

      if (data.percentageSplit && Number(data.percentageSplit) < 100 && Number(data.percentageSplit) > 0) {
        calc = applyPercentageSplit(calc, Number(data.percentageSplit), data.splitNotes);
      }

      if (!calc.factorSnapshot) return res.status(400).json({ message: "Provide a library factor, custom factor, or direct emissions total." });
      const { co2_kg, ch4_kg, n2o_kg, co2e_kg, calcMethod, methodologyRef, gwpUsed } = calc;

      const entryData: any = {
        projectId: data.projectId,
        scope: Number(data.scope),
        scopeCategory: data.scopeCategory,
        description: data.description,
        activityData: Number(data.activityData),
        activityUnit: data.activityUnit,
        emissionFactorId: data.emissionFactorId || undefined,
        customEmissionFactor: data.customEmissionFactor !== undefined ? Number(data.customEmissionFactor) : undefined,
        customFactorSource: data.customFactorSource || undefined,
        co2Emissions: co2_kg,
        ch4Emissions: ch4_kg,
        n2oEmissions: n2o_kg,
        totalCo2e: co2e_kg,
        percentageSplit: data.percentageSplit ? Number(data.percentageSplit) : undefined,
        splitNotes: data.splitNotes || undefined,
        cost: data.cost ? Number(data.cost) : undefined,
        costCurrency: data.costCurrency || "USD",
        dataQuality: data.dataQuality || "measured",
        evidenceReference: data.evidenceReference || undefined,
        notes: data.notes || undefined,
        uncertaintyPct: data.uncertaintyPct ?? undefined,
        calculationMethod: calcMethod,
        factorSnapshot: calc.factorSnapshot,
        verificationStatus: data.verificationStatus || "unverified",
        methodologyReference: methodologyRef || undefined,
        gwpSource: gwpUsed,
      };

      const entry = await storage.createEmissionEntry(entryData);

      await storage.createAuditLog({
        organizationId: orgId,
        projectId: entry.projectId,
        action: "create_emission_entry",
        entityType: "emission_entry",
        entityId: entry.id,
        newValue: entry,
        userId: (req.user as any).id,
        notes: `Added emission entry: ${entry.description} = ${co2e_kg.toFixed(4)} kgCO2e. Calculation: ${calcMethod}`,
      });

      res.status(201).json(entry);
    } catch (err: any) {
      if (err instanceof z.ZodError) return res.status(400).json(formatZodError(err));
      res.status(400).json({ error: "server_error", message: err.message });
    }
  });

  // Bulk import — accepts up to 1 000 entries, processes in parallel batches of 20
  app.post("/api/emission-entries/bulk", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const bulkSchema = z.object({
        entries: z.array(createEmissionEntryBodySchema).min(1).max(1000),
      });
      const parsed = bulkSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));

      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const userId = (req.user as any).id;

      // Verify every referenced project belongs to this org (deduplicated)
      const projectIds = Array.from(new Set(parsed.data.entries.map(e => e.projectId)));
      for (const pid of projectIds) {
        const owned = await assertProjectOwnership(pid, orgId);
        if (!owned) return res.status(403).json({ message: `Project ${pid} not found in your organization` });
        if (await isProjectLocked(pid, orgId)) return res.status(409).json({ message: LOCKED_MESSAGE });
      }

      let imported = 0;
      const errors: { row: number; message: string }[] = [];
      const BATCH_SIZE = 20;

      for (let i = 0; i < parsed.data.entries.length; i += BATCH_SIZE) {
        const batch = parsed.data.entries.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (data, batchIdx) => {
          const rowNum = i + batchIdx + 1;
          try {
            let calc: EmissionCalculationResult = {
              co2_kg: 0, ch4_kg: 0, n2o_kg: 0, co2e_kg: 0,
              calcMethod: "", methodologyRef: "", gwpUsed: "AR5",
            };

            if (data.emissionFactorId) {
              const ef = await storage.getEmissionFactor(data.emissionFactorId);
              if (!ef || (ef.organizationId && ef.organizationId !== orgId)) throw new Error("Emission factor not found in your factor library.");
              calc = calculateWithEmissionFactor(Number(data.activityData), data.activityUnit || "", ef as any);
            } else if (data.directCo2e !== undefined && data.directCo2e !== null && String(data.directCo2e) !== "") {
              const unit = (data.directCo2eUnit === "tCO2e" ? "tCO2e" : "kgCO2e") as "kgCO2e" | "tCO2e";
              calc = calculateDirectCo2e(Number(data.directCo2e), unit, data.customFactorSource);
            } else if (data.totalCo2e !== undefined && data.totalCo2e !== null && String(data.totalCo2e) !== "") {
              calc = calculateDirectCo2e(Number(data.totalCo2e), "kgCO2e", data.customFactorSource);
            } else if (data.customEmissionFactor !== undefined) {
              calc = calculateWithCustomFactor(
                Number(data.activityData), data.activityUnit || "",
                Number(data.customEmissionFactor), data.customFactorSource
              );
            }

            if (data.percentageSplit && Number(data.percentageSplit) < 100 && Number(data.percentageSplit) > 0) {
              calc = applyPercentageSplit(calc, Number(data.percentageSplit), data.splitNotes);
            }

            const { co2_kg, ch4_kg, n2o_kg, co2e_kg, calcMethod, methodologyRef, gwpUsed } = calc;
            if (!calc.factorSnapshot) throw new Error("Provide a library factor, custom factor, or direct emissions total.");
            const entry = await storage.createEmissionEntry({
              projectId: data.projectId,
              scope: Number(data.scope),
              scopeCategory: data.scopeCategory,
              description: data.description,
              activityData: Number(data.activityData),
              activityUnit: data.activityUnit,
              emissionFactorId: data.emissionFactorId || undefined,
              customEmissionFactor: data.customEmissionFactor !== undefined ? Number(data.customEmissionFactor) : undefined,
              customFactorSource: data.customFactorSource || undefined,
              co2Emissions: co2_kg,
              ch4Emissions: ch4_kg,
              n2oEmissions: n2o_kg,
              totalCo2e: co2e_kg,
              percentageSplit: data.percentageSplit ? Number(data.percentageSplit) : undefined,
              splitNotes: data.splitNotes || undefined,
              cost: data.cost ? Number(data.cost) : undefined,
              costCurrency: data.costCurrency || "USD",
              dataQuality: data.dataQuality || "measured",
              evidenceReference: data.evidenceReference || undefined,
              notes: data.notes || undefined,
              uncertaintyPct: data.uncertaintyPct ?? undefined,
              calculationMethod: calcMethod,
              factorSnapshot: calc.factorSnapshot,
              verificationStatus: data.verificationStatus || "unverified",
              methodologyReference: methodologyRef || undefined,
              gwpSource: gwpUsed,
            } as any);

            await storage.createAuditLog({
              organizationId: orgId,
              projectId: entry.projectId,
              action: "create_emission_entry",
              entityType: "emission_entry",
              entityId: entry.id,
              newValue: entry,
              userId,
              notes: `Bulk import: ${entry.description} = ${co2e_kg.toFixed(4)} kgCO2e. ${calcMethod}`,
            });

            imported++;
          } catch (err: any) {
            errors.push({ row: rowNum, message: err.message || "Unknown error" });
          }
        }));
      }

      res.json({ imported, errors });
    } catch (err: any) {
      if (err instanceof z.ZodError) return res.status(400).json(formatZodError(err));
      res.status(400).json({ error: "server_error", message: err.message });
    }
  });

  // Import a "sequenced" IoT telemetry feed (e.g. pulseCHECKER long-format
  // sensor export). Auto-matches/creates a client+project per (company_name,
  // location_name), diffs cumulative meter readings against the last stored
  // reading for that sensor, creates a Scope 1 mobile-combustion emission
  // entry for fuel-used deltas, and tracks engine-hours deltas for
  // utilization only (no emission entry).
  app.post("/api/telemetry-import", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const telemetryRowSchema = z.object({
        company_name: z.string().min(1),
        location_name: z.string().min(1),
        device_id: z.string().default(""),
        device_name: z.string().default(""),
        timestamp: z.union([z.number(), z.string()]),
        sensor_id: z.string().default(""),
        name: z.string().default(""),
        channel: z.union([z.string(), z.number()]).optional(),
        type: z.string().default(""),
        unit: z.string().default(""),
        value: z.union([z.number(), z.string()]),
      }).passthrough();
      const bodySchema = z.object({ rows: z.array(telemetryRowSchema).min(1).max(20000) });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));

      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const userId = (req.user as any).id;

      const feedRows = parsed.data.rows as TelemetryFeedRow[];

      // Load prior readings for every sensor referenced in this feed.
      const sensorIds = Array.from(new Set(feedRows.map(r => r.sensor_id).filter((id): id is string => !!id)));
      const priorReadings = new Map<string, PriorReading>();
      for (const sensorId of sensorIds) {
        const existing = await storage.getTelemetryReading(orgId, sensorId);
        if (existing) {
          priorReadings.set(sensorId, { lastValue: existing.lastValue, lastTimestamp: existing.lastTimestamp.getTime() });
        }
      }

      const plan = buildTelemetryImportPlan(feedRows, priorReadings);
      const groups = groupTelemetryPlanByLocation(plan);

      const existingClients = await storage.getClients(orgId);
      const summary = {
        clientsCreated: 0,
        projectsCreated: 0,
        entriesCreated: 0,
        totalFuelLitres: 0,
        utilizationUpdates: [] as { device: string; sensor: string; deltaHours: number }[],
        baselinesEstablished: 0,
        warnings: [] as string[],
      };

      // Diesel factor for converted-to-litres fuel deltas: complete (not CH4/N2O-only), litre-compatible,
      // and the closest match to each project's location (US when the project has none).
      const allFactors = (await storage.getEmissionFactors(orgId)).filter(f => f.isActive !== false);
      const dieselCandidates = allFactors.filter(f =>
        f.scopeCategory === "mobile_combustion" && f.gasCoverage !== "ch4_n2o" &&
        /diesel/i.test(f.activityType) && activityUnitsCompatible("litres", f.unit));
      const dieselFor = (loc: ProjectLocation) => bestFactorForLocation(dieselCandidates, loc.country ? loc : { country: "US" }).factor;

      for (const group of groups) {
        let client = existingClients.find(c => c.name.trim().toLowerCase() === group.companyName.trim().toLowerCase());
        if (!client) {
          client = await storage.createClient({
            organizationId: orgId,
            name: group.companyName,
          } as any);
          existingClients.push(client);
          summary.clientsCreated++;
          await storage.createAuditLog({
            organizationId: orgId,
            projectId: null,
            action: "create_client",
            entityType: "client",
            entityId: client.id,
            newValue: client,
            userId,
            notes: `Auto-created from telemetry import (company_name: ${group.companyName})`,
          } as any);
        }

        const clientProjects = await storage.getProjectsByClient(client.id, orgId);
        let project = clientProjects.find(p => p.name.trim().toLowerCase() === group.locationName.trim().toLowerCase());
        if (!project) {
          const year = new Date(group.rows[0]?.timestamp || Date.now()).getFullYear();
          project = await storage.createProject({
            organizationId: orgId,
            clientId: client.id,
            name: group.locationName,
            reportingPeriodStart: `${year}-01-01`,
            reportingPeriodEnd: `${year}-12-31`,
            projectType: "Telemetry Import",
            status: "active",
            notes: "Auto-created from an IoT telemetry feed import (pulseCHECKER-style).",
          } as any);
          summary.projectsCreated++;
          await storage.createAuditLog({
            organizationId: orgId,
            projectId: project.id,
            action: "create_project",
            entityType: "project",
            entityId: project.id,
            newValue: project,
            userId,
            notes: `Auto-created from telemetry import (location_name: ${group.locationName})`,
          } as any);
        }

        if (project.lockedAt) {
          summary.warnings.push(`${group.locationName}: inventory "${project.name}" is signed off and locked; its readings were skipped.`);
          continue;
        }

        for (const row of group.rows) {
          if (row.warning) summary.warnings.push(`${row.deviceName} / ${row.sensorName}: ${row.warning}`);
          if (row.isBaseline) summary.baselinesEstablished++;

          if (row.purpose === "fuel" && row.deltaLitres !== null && row.deltaLitres > 0) {
            let calc: EmissionCalculationResult;
            let emissionFactorId: string | undefined;
            const dieselFactor = dieselFor({ country: project.country, stateProvince: project.stateProvince, gridSubregion: project.gridSubregion });
            if (dieselFactor) {
              calc = calculateWithEmissionFactor(row.deltaLitres, "litres", dieselFactor as any);
              emissionFactorId = dieselFactor.id;
            } else {
              // No litre-based diesel factor in the library — fall back to a documented custom factor.
              calc = calculateWithCustomFactor(row.deltaLitres, "litres", 2.5349, "Diesel combustion (IPCC 2006 default, no matching library factor)");
            }

            const entry = await storage.createEmissionEntry({
              projectId: project.id,
              scope: 1,
              scopeCategory: "mobile_combustion",
              description: `${row.deviceName} — ${row.sensorName} (telemetry fuel-used delta)`,
              activityData: row.deltaLitres,
              activityUnit: "litres",
              emissionFactorId,
              customEmissionFactor: emissionFactorId ? undefined : 2.5349,
              customFactorSource: emissionFactorId ? undefined : "Diesel combustion (IPCC 2006 default)",
              co2Emissions: calc.co2_kg,
              ch4Emissions: calc.ch4_kg,
              n2oEmissions: calc.n2o_kg,
              totalCo2e: calc.co2e_kg,
              dataQuality: "measured",
              evidenceReference: `pulseCHECKER telemetry — sensor ${row.sensorId}`,
              notes: `Fuel used: ${row.delta?.toFixed(3)} ${row.unit} (${row.deltaLitres.toFixed(3)} litres) since last reading.`,
              calculationMethod: calc.calcMethod,
              factorSnapshot: calc.factorSnapshot,
              verificationStatus: "unverified",
              methodologyReference: calc.methodologyRef,
              gwpSource: calc.gwpUsed,
            } as any);

            summary.entriesCreated++;
            summary.totalFuelLitres += row.deltaLitres;

            await storage.createAuditLog({
              organizationId: orgId,
              projectId: project.id,
              action: "create_emission_entry",
              entityType: "emission_entry",
              entityId: entry.id,
              newValue: entry,
              userId,
              notes: `Telemetry import: ${entry.description} = ${calc.co2e_kg.toFixed(4)} kgCO2e`,
            } as any);
          }

          if (row.purpose === "utilization" && row.delta !== null && row.delta > 0) {
            summary.utilizationUpdates.push({ device: row.deviceName, sensor: row.sensorName, deltaHours: row.delta });
          }

          // Update the stored reading for this sensor regardless of outcome, so the next
          // import diffs against the latest known value.
          await storage.upsertTelemetryReading({
            organizationId: orgId,
            projectId: project.id,
            sensorId: row.sensorId,
            deviceId: row.deviceId,
            deviceName: row.deviceName,
            sensorName: row.sensorName,
            channel: row.channel || null,
            sensorType: row.sensorType,
            unit: row.unit,
            purpose: row.purpose,
            lastValue: row.value,
            lastTimestamp: new Date(row.timestamp),
          } as any);
        }
      }

      res.json(summary);
    } catch (err: any) {
      if (err instanceof z.ZodError) return res.status(400).json(formatZodError(err));
      res.status(400).json({ error: "server_error", message: err.message });
    }
  });

  // Latest telemetry readings for a project (fuel + utilization meters).
  app.get("/api/projects/:id/telemetry-readings", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const owned = await assertProjectOwnership(p(req.params.id), orgId);
    if (!owned) return res.status(404).json({ message: "Project not found" });
    const readings = await storage.getTelemetryReadingsByProject(p(req.params.id), orgId);
    res.json(readings);
  });

  app.patch("/api/emission-entries/:id", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const parsedPatch = patchEmissionEntryBodySchema.safeParse(req.body);
      if (!parsedPatch.success) {
        return res.status(400).json(formatZodError(parsedPatch.error));
      }
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const prev = await storage.getEmissionEntry(p(req.params.id), orgId);
      if (!prev) return res.status(404).json({ message: "Entry not found" });
      if (await isProjectLocked(prev.projectId, orgId)) return res.status(409).json({ message: LOCKED_MESSAGE });

      const { emissionFactorId, customEmissionFactor, customFactorSource, verificationStatus: newVerificationStatus } = parsedPatch.data;

      let calc: EmissionCalculationResult = {
        co2_kg: prev.co2Emissions ?? 0,
        ch4_kg: prev.ch4Emissions ?? 0,
        n2o_kg: prev.n2oEmissions ?? 0,
        co2e_kg: prev.totalCo2e ?? 0,
        calcMethod: prev.calculationMethod ?? "",
        methodologyRef: prev.methodologyReference ?? "",
        gwpUsed: prev.gwpSource ?? "AR5",
        factorSnapshot: prev.factorSnapshot,
      };

      const activity = parsedPatch.data.activityData ?? Number(prev.activityData);
      const activityUnit = parsedPatch.data.activityUnit ?? prev.activityUnit;
      const changingQuantity = parsedPatch.data.activityData !== undefined || parsedPatch.data.activityUnit !== undefined;
      const nextFactorId = emissionFactorId === undefined ? prev.emissionFactorId : emissionFactorId;
      let recalculated = false;

      if (nextFactorId && (emissionFactorId !== undefined || changingQuantity)) {
        const ef = await storage.getEmissionFactor(nextFactorId);
        if (!ef || (ef.organizationId && ef.organizationId !== orgId)) return res.status(404).json({ message: "Emission factor not found" });
        calc = calculateWithEmissionFactor(activity, activityUnit || "", ef as any);
        recalculated = true;
      } else if (!nextFactorId && (changingQuantity || customEmissionFactor !== undefined)) {
        const factor = customEmissionFactor ?? prev.customEmissionFactor;
        if (factor == null || (prev.calculationMethod || "").startsWith("Direct entry")) {
          return res.status(400).json({ message: "This record has no quantity-based factor. Edit its source data rather than reinterpreting a direct emissions total." });
        }
        if (activityUnit !== prev.activityUnit && !activityUnitsCompatible(activityUnit || "", prev.activityUnit || "")) {
          return res.status(400).json({ message: "The new unit is incompatible with this custom factor. Choose a factor with a documented unit." });
        }
        // An inline custom factor is per the saved unit. Preserve that basis
        // when editing the entered quantity's unit.
        const adaptedFactor = Number(factor) * convertActivity(1, activityUnit || "", prev.activityUnit || "");
        calc = calculateWithCustomFactor(activity, activityUnit || "", adaptedFactor, customFactorSource || prev.customFactorSource || undefined);
        recalculated = true;
      }

      if (recalculated && prev.percentageSplit && Number(prev.percentageSplit) < 100 && Number(prev.percentageSplit) > 0) {
        calc = applyPercentageSplit(calc, Number(prev.percentageSplit));
      }

      const { co2_kg, ch4_kg, n2o_kg, co2e_kg, calcMethod, methodologyRef, gwpUsed } = calc;

      const validVerificationStatuses = ["unverified", "internal_review", "third_party_verified", "assured"];
      const verificationUpdate: any = {};
      if (newVerificationStatus && validVerificationStatuses.includes(newVerificationStatus)) {
        verificationUpdate.verificationStatus = newVerificationStatus;
        verificationUpdate.verifiedBy = (req.user as any).username;
        verificationUpdate.verifiedAt = new Date();
      }

      const updates: any = {
        activityData: activity,
        activityUnit,
        emissionFactorId: nextFactorId,
        customEmissionFactor: nextFactorId ? null : (changingQuantity && activityUnit !== prev.activityUnit && prev.customEmissionFactor != null
          ? Number(customEmissionFactor ?? prev.customEmissionFactor) * convertActivity(1, activityUnit || "", prev.activityUnit || "")
          : (customEmissionFactor ?? prev.customEmissionFactor)),
        customFactorSource: nextFactorId ? null : (customFactorSource ?? prev.customFactorSource),
        co2Emissions: co2_kg,
        ch4Emissions: ch4_kg,
        n2oEmissions: n2o_kg,
        totalCo2e: co2e_kg,
        calculationMethod: calcMethod,
        factorSnapshot: calc.factorSnapshot,
        methodologyReference: methodologyRef || undefined,
        gwpSource: gwpUsed,
        ...verificationUpdate,
        ...(parsedPatch.data.description !== undefined ? { description: parsedPatch.data.description } : {}),
        ...(parsedPatch.data.uncertaintyPct !== undefined ? { uncertaintyPct: parsedPatch.data.uncertaintyPct } : {}),
      };

      const updated = await storage.updateEmissionEntry(p(req.params.id), updates);

      await storage.createAuditLog({
        organizationId: orgId,
        projectId: prev.projectId,
        action: "update_emission_entry",
        entityType: "emission_entry",
        entityId: prev.id,
        previousValue: prev,
        newValue: updated,
        userId: (req.user as any).id,
        notes: `Updated emission factor on "${prev.description}". New totalCo2e: ${co2e_kg.toFixed(4)} kgCO2e`,
      });

      // Notify org admins if verification status changed
      const previousStatus = prev.verificationStatus || "unverified";
      if (newVerificationStatus && validVerificationStatuses.includes(newVerificationStatus) && previousStatus !== newVerificationStatus) {
        await notifyVerificationStatusChange(orgId, prev, previousStatus, newVerificationStatus, getAppUrl(req));
      }

      res.json(updated);
    } catch (err: any) {
      if (err instanceof z.ZodError) return res.status(400).json(formatZodError(err));
      res.status(400).json({ error: "server_error", message: err.message });
    }
  });

  app.patch("/api/emission-entries/:id/verify", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const entry = await storage.getEmissionEntry(p(req.params.id), orgId);
      if (!entry) return res.status(404).json({ message: "Entry not found" });
      if (await isProjectLocked(entry.projectId, orgId)) return res.status(409).json({ message: LOCKED_MESSAGE });

      const { verificationStatus } = req.body;
      const validStatuses = ["unverified", "internal_review", "third_party_verified", "assured"];
      if (!validStatuses.includes(verificationStatus)) {
        return res.status(400).json({ message: "Invalid verification status" });
      }

      // Gate escalation on the automated double-check: an entry whose data fails
      // the checks cannot be marked verified until the failures are resolved.
      if (verificationStatus !== "unverified") {
        const factor = entry.emissionFactorId
          ? (await storage.getEmissionFactors(orgId)).find((f) => f.id === entry.emissionFactorId) ?? null
          : null;
        const docs = await storage.getDocumentsByProject(entry.projectId);
        const evidenceCount = docs.filter((d) => d.entryId === entry.id).length;
        const check = verifyEntry(entry, { factor, evidenceCount });
        if (check.failed > 0) {
          return res.status(422).json({
            error: "double_check_failed",
            message: "This entry can't be verified until it passes the data double-check.",
            failingChecks: check.checks.filter((c) => c.status === "fail"),
          });
        }
      }

      const previousStatus = entry.verificationStatus || "unverified";
      const updated = await storage.updateEmissionEntry(p(req.params.id), {
        verificationStatus,
        verifiedBy: (req.user as any).username,
        verifiedAt: new Date(),
      });

      await storage.createAuditLog({
        organizationId: orgId,
        projectId: entry.projectId,
        action: "update_verification_status",
        entityType: "emission_entry",
        entityId: entry.id,
        previousValue: { verificationStatus: previousStatus },
        newValue: { verificationStatus },
        userId: (req.user as any).id,
        notes: `Changed verification status of "${entry.description}" from "${previousStatus}" to "${verificationStatus}"`,
      });

      // Notify org admins if status actually changed
      if (previousStatus !== verificationStatus) {
        await notifyVerificationStatusChange(orgId, entry, previousStatus, verificationStatus, getAppUrl(req));
      }

      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });
  app.delete("/api/emission-entries/:id", requireEditor, requireActiveSubscription, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const entry = await storage.getEmissionEntry(p(req.params.id), orgId);
    if (!entry) return res.status(404).json({ message: "Entry not found" });
    if (await isProjectLocked(entry.projectId, orgId)) return res.status(409).json({ message: LOCKED_MESSAGE });

    await storage.deleteEmissionEntry(p(req.params.id));
    await storage.createAuditLog({
      organizationId: orgId,
      projectId: entry.projectId,
      action: "delete_emission_entry",
      entityType: "emission_entry",
      entityId: p(req.params.id),
      previousValue: entry,
      userId: (req.user as any).id,
      notes: `Deleted emission entry: ${entry.description} (was ${(entry.totalCo2e || 0).toFixed(4)} kgCO2e)`,
    });
    res.status(204).send();
  });

  // --- Audit Logs ---
  app.get("/api/audit-logs", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const logs = await storage.getAuditLogs(orgId);
    res.json(logs);
  });

  app.get("/api/projects/:id/audit-logs", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const logs = await storage.getAuditLogsByProject(p(req.params.id), orgId);
    res.json(logs);
  });

  app.get("/api/audit-logs/export", requireAuth, requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const logs = await storage.getAuditLogs(orgId);
    const csv = generateAuditCSV(logs);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", "attachment; filename=audit_trail.csv");
    res.send(csv);
  });

  // --- Reports / Export ---
  app.get("/api/projects/:id/report", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const entries = await storage.getEmissionEntriesByProject(p(req.params.id), orgId);
    const factors = await storage.getEmissionFactors();

    const csv = generateReportCSV(entries, factors, project);
    await markReportDoneForUser((req.user as any).id);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename=${encodeURIComponent(project.name)}_report.csv`);
    res.send(csv);
  });

  app.get("/api/projects/:id/audit-report", requireAuth, requireEditor, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const logs = await storage.getAuditLogsByProject(p(req.params.id), orgId);
    const csv = generateAuditCSV(logs);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", "attachment; filename=audit_trail.csv");
    res.send(csv);
  });

  app.get("/api/projects/:id/report/docx", requireAuth, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const project = await storage.getProject(p(req.params.id), orgId);
      if (!project) return res.status(403).json({ message: "Access denied" });

      const [client, org, entries, factors, auditLogs, targets] = await Promise.all([
        project.clientId ? storage.getClient(project.clientId, orgId) : Promise.resolve(null),
        storage.getOrganization(orgId),
        storage.getEmissionEntriesByProject(p(req.params.id), orgId),
        storage.getEmissionFactors(),
        storage.getAuditLogsByProject(p(req.params.id)),
        storage.getReductionTargetsByProject(p(req.params.id)),
      ]);

      const scope1 = entries.filter(e => e.scope === 1);
      const scope2 = entries.filter(e => e.scope === 2);
      const scope3 = entries.filter(e => e.scope === 3);

      const scope1Total = scope1.reduce((s, e) => s + (e.totalCo2e || 0), 0);
      const scope2Total = scope2.reduce((s, e) => s + (e.totalCo2e || 0), 0);
      const scope3Total = scope3.reduce((s, e) => s + (e.totalCo2e || 0), 0);
      const grandTotal = scope1Total + scope2Total + scope3Total;

      // Summarise emission factor sources used
      const usedFactors = entries.map(e => historicalReportFactor(e, factors.find(f => f.id === e.emissionFactorId)));
      const efSourceMap = new Map<string, { source: string; count: number; year: string | null; coverage: string; license: string | null }>();
      usedFactors.forEach(f => {
        const key = `${f.source}|${f.sourceYear}|${f.gwpSource}`;
        if (!efSourceMap.has(key)) efSourceMap.set(key, { source: f.source, count: 0, year: f.sourceYear, coverage: f.category || "", license: f.sourceLicense });
        efSourceMap.get(key)!.count++;
      });

      // Data quality breakdown
      const total = entries.length || 1;
      const measuredCount = entries.filter(e => ["measured", "calculated"].includes(e.dataQuality || "")).length;
      const verifiedPct = Math.round((measuredCount / total) * 100);

      // Primary reduction target
      const primaryTarget = targets?.[0] || null;

      const buffer = await generateGHGReport({
        company: {
          name: client?.name || "Unknown Company",
          industry: client?.industry || undefined,
          country: client?.country || undefined,
          contactName: client?.contactName || undefined,
          contactEmail: client?.contactEmail || undefined,
        },
        project: {
          name: project.name,
          reportingPeriodStart: project.reportingPeriodStart,
          reportingPeriodEnd: project.reportingPeriodEnd,
          baselineYear: project.baselineYear || undefined,
          methodology: project.methodology || undefined,
          inventoryBoundary: project.inventoryBoundary,
        },
        emissions: {
          scope1: scope1.map(e => ({ scopeCategory: e.scopeCategory, totalCo2e: e.totalCo2e || 0, description: e.description })),
          scope2: scope2.map(e => ({ scopeCategory: e.scopeCategory, totalCo2e: e.totalCo2e || 0, description: e.description })),
          scope3: scope3.map(e => ({ scopeCategory: e.scopeCategory, totalCo2e: e.totalCo2e || 0, description: e.description })),
        },
        totals: { scope1Total, scope2Total, scope3Total, grandTotal },
        scope2Method: scope2.some(e => historicalReportFactor(e, factors.find(f => f.id === e.emissionFactorId)).isMarketBased) ? "both" : "location",
        emissionFactors: Array.from(efSourceMap.values()).map(s => ({ source: s.source, count: s.count, year: s.year || undefined, coverage: s.coverage, license: s.license || undefined })),
        calculationRecords: entries.map(e => ({ description: e.description, basis: describeHistoricalBasis(e, factors.find(f => f.id === e.emissionFactorId)) })),
        targets: primaryTarget ? {
          targetYear: primaryTarget.targetYear ? Number(primaryTarget.targetYear) : undefined,
          baselineYear: primaryTarget.baselineYear || undefined,
          baselineEmissions: primaryTarget.baselineEmissions || undefined,
          targetReductionPct: primaryTarget.targetReductionPct || undefined,
          methodology: primaryTarget.methodology || undefined,
        } : null,
        auditLog: auditLogs.map(l => ({ timestamp: l.timestamp?.toString(), action: l.action, entityType: l.entityType, entityId: l.entityId || undefined, notes: l.notes || undefined })),
        dataQuality: { verifiedPct, estimatedPct: 100 - verifiedPct },
        reportTitle: project.reportTitle || undefined,
        preparedBy: {
          name: project.preparerName || org?.reportPreparer || org?.firmName || "Sustainability Consultant",
          title: "Sustainability Consultant",
          organization: org?.firmName || (org?.whiteLabel ? org?.name : "Headwaters Carbon Accounting"),
          date: new Date().toISOString().split("T")[0],
        },
        logoImage: org?.logoUrl ? await logoStorage.read(orgId, org.logoUrl) : undefined,
        brand: { accentColor: org?.brandColor, whiteLabel: org?.whiteLabel },
      });

      await markReportDoneForUser((req.user as any).id);
      const filename = `${project.name.replace(/[^a-z0-9]/gi, "_")}_GHG_Report.docx`;
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(buffer);

      // Send notification email to requesting user if they have that pref enabled
      try {
        const requestingUser = req.user as any;
        const user = await storage.getUser(requestingUser.id);
        if (user) {
          const prefs = user.notificationPreferences ?? { verificationStatusChange: true, reportGenerated: true };
          if (prefs.reportGenerated) {
            await sendReportGeneratedEmail(user.email || user.username, {
              projectName: project.name,
              projectId: project.id,
              appUrl: getAppUrl(req),
            });
          }
        }
      } catch (emailErr) {
        console.error("[Notify] Failed to send report generated email:", emailErr);
      }
    } catch (err) {
      console.error("DOCX generation error:", err);
      if (err instanceof LogoError) return res.status(err.status).json({ message: err.message });
      res.status(500).json({ message: "Failed to generate report" });
    }
  });

  app.get("/api/export-all", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const entries = await storage.getEmissionEntries(orgId);
    const factors = await storage.getEmissionFactors();
    const csv = generateReportCSV(entries, factors);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", "attachment; filename=all_emissions_report.csv");
    res.send(csv);
  });

  // --- Documents ---
  app.get("/api/documents", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const docs = await storage.getDocuments(orgId);
    res.json(docs);
  });

  app.post("/api/documents", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const projectOwned = await assertProjectOwnership(req.body.projectId, orgId);
      if (!projectOwned) return res.status(403).json({ message: "Project not found in your organization" });
      const parsed = insertDocumentSchema.parse(req.body);
      const doc = await storage.createDocument(parsed);
      await storage.createAuditLog({
        organizationId: orgId,
        projectId: doc.projectId || undefined,
        action: "upload_document",
        entityType: "document",
        entityId: doc.id,
        newValue: doc,
        userId: (req.user as any).id,
        notes: `Uploaded document: ${doc.name}`,
      });
      res.status(201).json(doc);
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(formatZodError(err));
      }
      res.status(400).json({ message: err.message });
    }
  });

  // --- Reduction Targets ---
  app.get("/api/reduction-targets", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const targets = await storage.getReductionTargets(orgId);
    res.json(targets);
  });

  app.get("/api/projects/:id/targets", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const project = await storage.getProject(p(req.params.id), orgId);
    if (!project) return res.status(403).json({ message: "Access denied" });
    const targets = await storage.getReductionTargetsByProject(p(req.params.id));
    res.json(targets);
  });

  app.post("/api/reduction-targets", requireEditor, requireActiveSubscription, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const projectOwned = await assertProjectOwnership(req.body.projectId, orgId);
      if (!projectOwned) return res.status(403).json({ message: "Project not found in your organization" });
      const parsed = insertReductionTargetSchema.parse(req.body);
      const target = await storage.createReductionTarget(parsed);
      await storage.createAuditLog({
        organizationId: orgId,
        projectId: target.projectId,
        action: "create_reduction_target",
        entityType: "reduction_target",
        entityId: target.id,
        newValue: target,
        userId: (req.user as any).id,
        notes: `Set reduction target: ${target.targetReductionPct}% by ${target.targetYear} from ${target.baselineYear} baseline`,
      });
      res.status(201).json(target);
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        return res.status(400).json(formatZodError(err));
      }
      res.status(400).json({ message: err.message });
    }
  });

  app.delete("/api/reduction-targets/:id", requireEditor, requireActiveSubscription, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const target = await storage.getReductionTarget(p(req.params.id));
    if (!target) return res.status(404).json({ message: "Reduction target not found" });
    const projectOwned = await assertProjectOwnership(target.projectId, orgId);
    if (!projectOwned) return res.status(403).json({ message: "Target not found in your organization" });
    await storage.deleteReductionTarget(p(req.params.id));
    res.status(204).send();
  });

  app.delete("/api/documents/:id", requireEditor, requireActiveSubscription, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization" });
    const doc = await storage.getDocument(p(req.params.id));
    if (!doc) return res.status(404).json({ message: "Document not found" });
    const projectOwned = await assertProjectOwnership(doc.projectId, orgId);
    if (!projectOwned) return res.status(403).json({ message: "Document not found in your organization" });
    await storage.deleteDocument(p(req.params.id));
    await storage.createAuditLog({
      organizationId: orgId,
      projectId: doc.projectId || undefined,
      action: "delete_document",
      entityType: "document",
      entityId: p(req.params.id),
      previousValue: doc,
      userId: (req.user as any).id,
      notes: `Deleted document: ${doc.name}`,
    });
    res.status(204).send();
  });

  // --- Billing ---

  // Get publishable key (public)
  app.get("/api/billing/publishable-key", async (_req, res) => {
    if (isBetaMode()) return res.status(409).json({ message: "Billing is disabled during the free beta." });
    try {
      const key = await getStripePublishableKey();
      res.json({ publishableKey: key });
    } catch (err: any) {
      res.status(503).json({ message: "Stripe not configured" });
    }
  });

  // Get available plans from Stripe. Results are cached in-memory for
  // PLANS_CACHE_TTL_MS (default 5 min) to keep the pricing page fast and
  // reduce Stripe API round-trips. The cache is cleared on server restart.
  app.get("/api/billing/plans", async (_req, res) => {
    if (isBetaMode()) return res.json({ plans: [], betaMode: true });
    try {
      const now = Date.now();
      if (plansCacheData && now - plansCacheTimestamp < PLANS_CACHE_TTL_MS) {
        return res.json({ plans: plansCacheData });
      }

      const stripe = await getUncachableStripeClient();

      // Fetch all active products (list is immediately consistent, unlike search).
      // Paginate to handle accounts with more than 100 products.
      let productsPage = await stripe.products.list({ active: true, limit: 100 });
      const products = [...productsPage.data];
      while (productsPage.has_more) {
        productsPage = await stripe.products.list({
          active: true, limit: 100,
          starting_after: productsPage.data[productsPage.data.length - 1].id,
        });
        products.push(...productsPage.data);
      }

      const plans: BillingPlan[] = await Promise.all(
        products.map(async (product) => {
          const pricesPage = await stripe.prices.list({
            product: product.id,
            active: true,
            limit: 10,
          });
          return {
            id: product.id,
            name: product.name,
            description: product.description ?? null,
            metadata: (product.metadata as Record<string, unknown>) ?? null,
            prices: pricesPage.data.map((pr) => ({
              id: pr.id,
              unit_amount: pr.unit_amount,
              currency: pr.currency,
              recurring: pr.recurring
                ? {
                    interval: pr.recurring.interval as "month" | "year" | "week" | "day",
                    interval_count: pr.recurring.interval_count,
                  }
                : null,
            })),
          };
        })
      );

      plansCacheData = plans;
      plansCacheTimestamp = Date.now();

      res.json({ plans });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[Billing] Plans error:", message);
      res.json({ plans: [] });
    }
  });

  // Get current subscription for the org
  app.get("/api/billing/subscription", requireAuth, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });
    const org = await storage.getOrganization(orgId);
    if (!org) return res.status(404).json({ message: "Organization not found" });

    let subscriptionDetails: SubscriptionRow | null = null;
    if (org.stripeSubscriptionId && !isBetaMode()) {
      try {
        const stripe = await getUncachableStripeClient();
        const sub = await stripe.subscriptions.retrieve(org.stripeSubscriptionId);
        // Newer Stripe API versions report the billing period on each subscription item.
        const item = sub.items?.data?.[0] as { current_period_end?: number } | undefined;
        const legacy = sub as unknown as { current_period_end?: number };
        subscriptionDetails = {
          id: sub.id,
          status: sub.status,
          current_period_end: item?.current_period_end ?? legacy.current_period_end ?? null,
          cancel_at_period_end: sub.cancel_at_period_end ?? null,
          trial_end: sub.trial_end ?? null,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn("[Billing] Subscription lookup failed:", message);
      }
    }

    const planTier = effectivePlanTier(org.planTier);
    const planLimits = PLAN_LIMITS[planTier];

    const [orgMembers, customFactorCount] = await Promise.all([
      storage.getOrgMembers(orgId),
      storage.getCustomEmissionFactorCount(orgId),
    ]);

    res.json({
      planTier,
      betaAccess: isBetaMode(),
      subscriptionStatus: org.subscriptionStatus ?? "inactive",
      stripeCustomerId: org.stripeCustomerId,
      stripeSubscriptionId: org.stripeSubscriptionId,
      clientsCreatedTotal: org.clientsCreatedTotal ?? 0,
      subscription: subscriptionDetails,
      usage: {
        seatCount: orgMembers.length,
        customFactorCount,
        hasLogo: !!org.logoUrl,
      },
      limits: {
        // Infinity is not JSON-serializable; use null to mean "unlimited"
        maxTeamSeats: isFinite(planLimits.maxTeamSeats) ? planLimits.maxTeamSeats : null,
        maxCustomFactors: isFinite(planLimits.maxCustomFactors) ? planLimits.maxCustomFactors : null,
        allowBranding: planLimits.allowBranding,
      },
    });
  });

  // Create Stripe checkout session
  app.post("/api/billing/create-checkout-session", requireAuth, requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });
    const { priceId } = req.body;
    if (!priceId) return res.status(400).json({ message: "priceId is required" });

    try {
      const stripe = await getUncachableStripeClient();
      const org = await storage.getOrganization(orgId);
      if (!org) return res.status(404).json({ message: "Organization not found" });

      let customerId = org.stripeCustomerId;
      if (!customerId) {
        const customer = await stripe.customers.create({
          name: org.name,
          metadata: { organizationId: orgId },
        });
        customerId = customer.id;
        await storage.updateOrganizationStripe(orgId, { stripeCustomerId: customerId });
      }

      const baseUrl = getTrustedBaseUrl(req);
      const session = await stripe.checkout.sessions.create({
        customer: customerId,
        payment_method_types: ["card"],
        line_items: [{ price: priceId, quantity: 1 }],
        mode: "subscription",
        subscription_data: { trial_period_days: 7 },
        payment_method_collection: "always",
        success_url: `${baseUrl}/settings/billing?success=1`,
        cancel_url: `${baseUrl}/pricing?canceled=1`,
        metadata: { organizationId: orgId },
      });

      res.json({ url: session.url });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[Billing] Checkout error:", message);
      res.status(500).json({ message });
    }
  });

  // Create Stripe customer portal session
  app.post("/api/billing/create-portal-session", requireAuth, requireAdmin, async (req, res) => {
    const orgId = getOrgId(req);
    if (!orgId) return res.status(400).json({ message: "No organization" });

    try {
      const org = await storage.getOrganization(orgId);
      if (!org?.stripeCustomerId) {
        return res.status(400).json({ message: "No Stripe customer found. Please subscribe first." });
      }

      const stripe = await getUncachableStripeClient();
      const baseUrl = getTrustedBaseUrl(req);
      const portalSession = await stripe.billingPortal.sessions.create({
        customer: org.stripeCustomerId,
        return_url: `${baseUrl}/settings/billing`,
      });

      res.json({ url: portalSession.url });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[Billing] Portal error:", message);
      res.status(500).json({ message });
    }
  });

  // --- Global error handler ---
  // Must be last middleware (4-arg signature) to catch all unhandled errors
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error("[Global Error Handler]", err?.message ?? err);

    if (err instanceof z.ZodError) {
      return res.status(400).json(formatZodError(err));
    }

    // Multer errors
    if (err?.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ message: "File too large. Maximum size is 20MB." });
    }

    const status = err?.status ?? err?.statusCode ?? 500;
    const message = status < 500
      ? (err?.message ?? "Bad request")
      : "An unexpected error occurred. Please try again.";

    res.status(status).json({ error: "server_error", message });
  });

  return httpServer;
}

function escapeCSV(val: any): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

function generateReportCSV(entries: any[], factors: EmissionFactor[], project?: any): string {
  const headers = [
    "Entry ID",
    "Project",
    "Scope",
    "Category",
    "Description",
    "Activity Data",
    "Unit",
    "Emission Factor ID",
    "Emission Factor Value (kgCO2e/unit)",
    "Emission Factor Source",
    "Emission Factor Year",
    "Emission Factor Methodology",
    "Market/Location Based",
    "GWP Source",
    "CO2 (kg)",
    "CH4 (kgCO2e)",
    "N2O (kgCO2e)",
    "Total CO2e (kg)",
    "Calculation Method (full trace)",
    "Data Quality Tier",
    "Verification Status",
    "Methodology Reference",
    "% Split",
    "Split Notes",
    "Cost",
    "Currency",
    "Evidence Reference",
    "Uncertainty %",
    "Notes",
    "Created At",
    "Updated At",
    "Historical Basis",
    "Original Factor Version",
    "Factor Geography",
    "Applied Factor Unit",
    "Historical Snapshot (JSON)",
    "Reporting Boundary and Exclusions (management assessment)",
  ];

  let csv = headers.map(h => escapeCSV(h)).join(",") + "\n";

  for (const e of entries) {
    const ef = historicalReportFactor(e, factors.find((f) => f.id === e.emissionFactorId));
    const applied = resolveAppliedFactor(e, factors.find((f) => f.id === e.emissionFactorId));
    const row = [
      e.id,
      project?.name || e.projectId,
      `Scope ${e.scope}`,
      e.scopeCategory,
      e.description || "",
      e.activityData,
      e.activityUnit,
      e.emissionFactorId || (e.customEmissionFactor ? "CUSTOM" : ""),
      applied.kind === "direct" ? "" : applied.value ?? "",
      ef ? `${ef.source}` : (e.customFactorSource || "Custom"),
      ef ? (ef.sourceYear || "") : "",
      ef ? (ef.methodology || "") : (e.customFactorSource || ""),
      ef ? (ef.isMarketBased ? "Market-based" : "Location-based") : "",
      e.factorSnapshot?.gwp || e.gwpSource || "Not recorded",
      (e.co2Emissions || 0).toFixed(6),
      (e.ch4Emissions || 0).toFixed(6),
      (e.n2oEmissions || 0).toFixed(6),
      (e.totalCo2e || 0).toFixed(6),
      e.calculationMethod || "",
      e.dataQuality || "measured",
      e.verificationStatus || "unverified",
      e.methodologyReference || "",
      e.percentageSplit || 100,
      e.splitNotes || "",
      e.cost || "",
      e.costCurrency || "",
      e.evidenceReference || "",
      e.uncertaintyPct || "",
      e.notes || "",
      e.createdAt || "",
      e.updatedAt || "",
      applied.basis,
      e.factorSnapshot?.factorVersion || "Not recorded",
      applied.geography,
      applied.unit || "",
      e.factorSnapshot ? JSON.stringify(e.factorSnapshot) : "Legacy record: no structured historical snapshot",
      project ? boundaryReportLines(project.inventoryBoundary).join("\n") : "See project report for reporting-boundary decisions",
    ];
    csv += row.map(v => escapeCSV(v)).join(",") + "\n";
  }

  return csv;
}

function generateAuditCSV(logs: any[]): string {
  const headers = [
    "Audit ID",
    "Timestamp (UTC)",
    "Action",
    "Entity Type",
    "Entity ID",
    "Project ID",
    "User ID",
    "IP Address",
    "Previous Value (JSON)",
    "New Value (JSON)",
    "Notes",
  ];
  let csv = headers.map(h => escapeCSV(h)).join(",") + "\n";

  for (const l of logs) {
    const row = [
      l.id || "",
      l.timestamp || "",
      l.action,
      l.entityType,
      l.entityId || "",
      l.projectId || "",
      l.userId || "",
      l.ipAddress || "",
      l.previousValue ? JSON.stringify(l.previousValue) : "",
      l.newValue ? JSON.stringify(l.newValue) : "",
      l.notes || "",
    ];
    csv += row.map(v => escapeCSV(v)).join(",") + "\n";
  }

  return csv;
}

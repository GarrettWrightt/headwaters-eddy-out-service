import type { Express, Request, Response } from "express";
import multer from "multer";
import { storage } from "./storage";
import { getOrgId, requireAdmin, requireAuth } from "./middleware";
import { effectivePlanTier } from "./beta";
import { PLAN_LIMITS, PLAN_TIERS, PLAN_NAMES } from "@shared/plan-tiers";
import { isLegacyLogo, LOGO_MIME_TYPES, LogoError, logoStorage } from "./logo-storage";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 },
  fileFilter: (_req, file, cb) => cb(null, LOGO_MIME_TYPES.includes(file.mimetype)),
}).single("logo");

function failure(res: Response, error: unknown) {
  if (!(error instanceof LogoError)) console.error("[Logo]", error);
  return res.status(error instanceof LogoError ? error.status : 500).json({
    message: error instanceof LogoError ? error.message : "Could not save logo changes. Please retry.",
  });
}

async function cleanup(orgId: string, reference: string): Promise<string | undefined> {
  try { await logoStorage.remove(orgId, reference); }
  catch (error) {
    console.error("[Logo] Unused logo cleanup failed", error);
    return "Your changes were saved, but an unused image could not be deleted from storage.";
  }
}

/** Upload first, then atomically swap the reference; concurrent edits cannot erase each other. */
export async function saveDurableLogo(orgId: string, previous: string | null, data: Buffer) {
  const reference = await logoStorage.upload(orgId, data);
  try {
    if (!await storage.compareAndSetOrganizationLogo(orgId, previous, reference)) {
      throw new LogoError("The logo changed while saving. Refresh and retry.", 409);
    }
  } catch (error) {
    await cleanup(orgId, reference);
    throw error;
  }
  const warning = previous ? await cleanup(orgId, previous) : undefined;
  return { logoUrl: reference, warning };
}

export function registerLogoRoutes(app: Express) {
  const readLogo = async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const org = await storage.getOrganization(orgId);
      // Match the entire saved URL, not just a guessed filename or object key.
      if (!org?.logoUrl || req.path !== org.logoUrl) return res.status(404).json({ message: "Logo not found" });
      const image = await logoStorage.read(orgId, org.logoUrl);
      res.type(image.type === "jpg" ? "image/jpeg" : `image/${image.type}`).send(image.data);
    } catch (error) { failure(res, error); }
  };
  app.get("/api/organizations/logo/:orgId/:filename", requireAuth, readLogo);
  app.get("/uploads/logos/:filename", requireAuth, readLogo);
  // Never let unsupported legacy paths fall through to a static file server.
  app.use("/uploads/logos", (_req, res) => { res.status(404).end(); });

  app.post("/api/organizations/logo", requireAuth, requireAdmin, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const org = await storage.getOrganization(orgId);
      if (!org) return res.status(404).json({ message: "Organization not found" });
      const tier = effectivePlanTier(org.planTier);
      if (!(PLAN_LIMITS[tier] ?? PLAN_LIMITS[PLAN_TIERS.FREE]).allowBranding) {
        return res.status(403).json({ message: `Logo upload is not available on your ${PLAN_NAMES[tier]} plan.` });
      }
      upload(req, res, async (error) => {
        if (error) return res.status(400).json({ message: error.code === "LIMIT_FILE_SIZE" ? "Logo must be under 5 MB." : "Upload one JPG, PNG, GIF, or BMP image under 5 MB." });
        try {
          if (!req.file) throw new LogoError("No image uploaded. Use JPG, PNG, GIF, or BMP.", 400);
          res.json(await saveDurableLogo(orgId, org.logoUrl, req.file.buffer));
        } catch (error) { failure(res, error); }
      });
    } catch (error) { failure(res, error); }
  });

  app.post("/api/organizations/logo/migrate", requireAuth, requireAdmin, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const org = await storage.getOrganization(orgId);
      if (!org?.logoUrl || !isLegacyLogo(org.logoUrl)) throw new LogoError("No local logo needs migration.", 409);
      const image = await logoStorage.read(orgId, org.logoUrl);
      // Preserving existing branding is allowed even after a plan downgrade.
      res.json(await saveDurableLogo(orgId, org.logoUrl, image.data));
    } catch (error) { failure(res, error); }
  });

  app.delete("/api/organizations/logo", requireAuth, requireAdmin, async (req, res) => {
    try {
      const orgId = getOrgId(req);
      if (!orgId) return res.status(403).json({ message: "No organization" });
      const org = await storage.getOrganization(orgId);
      if (!org) return res.status(404).json({ message: "Organization not found" });
      if (!await storage.compareAndSetOrganizationLogo(orgId, org.logoUrl, null)) {
        throw new LogoError("The logo changed while removing it. Refresh and retry.", 409);
      }
      const warning = org.logoUrl ? await cleanup(orgId, org.logoUrl) : undefined;
      res.json({ logoUrl: null, warning });
    } catch (error) { failure(res, error); }
  });
}

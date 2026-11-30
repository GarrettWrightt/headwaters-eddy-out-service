import type { Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { isBetaMode } from "./beta";

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (req.isAuthenticated()) return next();
  res.status(401).json({ message: "Unauthorized" });
}

export function getOrgId(req: Request): string {
  return (req.user as any)?.organizationId;
}

export function requireEditor(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) return res.status(401).json({ message: "Unauthorized" });
  const role = (req.user as any)?.role;
  if (role === "viewer") return res.status(403).json({ message: "Viewers cannot modify data" });
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) return res.status(401).json({ message: "Unauthorized" });
  const role = (req.user as any)?.role;
  if (role !== "admin") return res.status(403).json({ message: "Only admins can perform this action" });
  next();
}

const ACTIVE_STATUSES = new Set(["active", "trialing"]);

export async function requireActiveSubscription(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ message: "Unauthorized" });
    const orgId = getOrgId(req);
    if (!orgId) return res.status(403).json({ message: "No organization found" });
    const org = await storage.getOrganization(orgId);
    if (!org) return res.status(403).json({ message: "Organization not found" });
    if (isBetaMode()) return next();
    if (!ACTIVE_STATUSES.has(org.subscriptionStatus ?? "")) {
      return res.status(402).json({ message: "An active subscription is required to perform this action.", code: "SUBSCRIPTION_REQUIRED" });
    }
    next();
  } catch (err) {
    next(err);
  }
}

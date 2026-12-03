import { describe, it, expect, vi, beforeAll } from "vitest";
import express, { type Request, type Response, type NextFunction } from "express";
import request from "supertest";
import { requireEditor, requireAdmin, requireAuth } from "../middleware";

function makeApp(role: string | null) {
  const app = express();
  app.use(express.json());

  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (role !== null) {
      req.isAuthenticated = () => true;
      (req as any).user = { id: "user-1", role, organizationId: "org-1" };
    } else {
      req.isAuthenticated = () => false;
      (req as any).user = undefined;
    }
    next();
  });

  app.post("/api/clients", requireEditor, (_req, res) => res.status(201).json({ ok: true }));
  app.patch("/api/clients/:id", requireEditor, (_req, res) => res.status(200).json({ ok: true }));
  app.delete("/api/clients/:id", requireAdmin, (_req, res) => res.status(200).json({ ok: true }));

  app.post("/api/projects", requireEditor, (_req, res) => res.status(201).json({ ok: true }));
  app.patch("/api/projects/:id", requireEditor, (_req, res) => res.status(200).json({ ok: true }));
  app.delete("/api/projects/:id", requireAdmin, (_req, res) => res.status(200).json({ ok: true }));

  app.post("/api/emission-entries", requireEditor, (_req, res) => res.status(201).json({ ok: true }));
  app.patch("/api/emission-entries/:id", requireEditor, (_req, res) => res.status(200).json({ ok: true }));
  app.delete("/api/emission-entries/:id", requireEditor, (_req, res) => res.status(200).json({ ok: true }));

  app.post("/api/documents", requireEditor, (_req, res) => res.status(201).json({ ok: true }));
  app.delete("/api/documents/:id", requireEditor, (_req, res) => res.status(200).json({ ok: true }));

  app.post("/api/reduction-targets", requireEditor, (_req, res) => res.status(201).json({ ok: true }));
  app.delete("/api/reduction-targets/:id", requireEditor, (_req, res) => res.status(200).json({ ok: true }));

  app.post("/api/import/pdf", requireEditor, (_req, res) => res.status(200).json({ ok: true }));

  app.post("/api/team/invite", requireAdmin, (_req, res) => res.status(201).json({ ok: true }));
  app.patch("/api/team/members/:userId/role", requireAdmin, (_req, res) => res.status(200).json({ ok: true }));
  app.delete("/api/team/members/:userId", requireAdmin, (_req, res) => res.status(200).json({ ok: true }));
  app.delete("/api/team/invitations/:id", requireAdmin, (_req, res) => res.status(200).json({ ok: true }));

  app.post("/api/billing/create-checkout-session", requireAuth, requireAdmin, (_req, res) => res.status(200).json({ ok: true }));
  app.post("/api/billing/create-portal-session", requireAuth, requireAdmin, (_req, res) => res.status(200).json({ ok: true }));

  return app;
}

const EDITOR_WRITE_ROUTES: Array<[string, string]> = [
  ["POST", "/api/clients"],
  ["PATCH", "/api/clients/abc"],
  ["POST", "/api/projects"],
  ["PATCH", "/api/projects/abc"],
  ["POST", "/api/emission-entries"],
  ["PATCH", "/api/emission-entries/abc"],
  ["DELETE", "/api/emission-entries/abc"],
  ["POST", "/api/documents"],
  ["DELETE", "/api/documents/abc"],
  ["POST", "/api/reduction-targets"],
  ["DELETE", "/api/reduction-targets/abc"],
  ["POST", "/api/import/pdf"],
];

const ADMIN_ONLY_ROUTES: Array<[string, string]> = [
  ["DELETE", "/api/clients/abc"],
  ["DELETE", "/api/projects/abc"],
  ["POST", "/api/team/invite"],
  ["PATCH", "/api/team/members/abc/role"],
  ["DELETE", "/api/team/members/abc"],
  ["DELETE", "/api/team/invitations/abc"],
  ["POST", "/api/billing/create-checkout-session"],
  ["POST", "/api/billing/create-portal-session"],
];

describe("Viewer cannot access write endpoints", () => {
  const viewerApp = makeApp("viewer");

  for (const [method, path] of EDITOR_WRITE_ROUTES) {
    it(`${method} ${path} returns 403 for viewer`, async () => {
      const res = await (request(viewerApp) as any)[method.toLowerCase()](path).send({});
      expect(res.status).toBe(403);
      expect(res.body.message).toBe("Viewers cannot modify data");
    });
  }

  for (const [method, path] of ADMIN_ONLY_ROUTES) {
    it(`${method} ${path} returns 403 for viewer`, async () => {
      const res = await (request(viewerApp) as any)[method.toLowerCase()](path).send({});
      expect(res.status).toBe(403);
      expect(res.body.message).toBe("Only admins can perform this action");
    });
  }
});

describe("Editor can access editor-level write endpoints", () => {
  const editorApp = makeApp("editor");

  for (const [method, path] of EDITOR_WRITE_ROUTES) {
    it(`${method} ${path} passes middleware for editor (200/201)`, async () => {
      const res = await (request(editorApp) as any)[method.toLowerCase()](path).send({});
      expect([200, 201]).toContain(res.status);
    });
  }

  for (const [method, path] of ADMIN_ONLY_ROUTES) {
    it(`${method} ${path} returns 403 for editor (admin-only)`, async () => {
      const res = await (request(editorApp) as any)[method.toLowerCase()](path).send({});
      expect(res.status).toBe(403);
      expect(res.body.message).toBe("Only admins can perform this action");
    });
  }
});

describe("Admin can access all write endpoints", () => {
  const adminApp = makeApp("admin");

  for (const [method, path] of [...EDITOR_WRITE_ROUTES, ...ADMIN_ONLY_ROUTES]) {
    it(`${method} ${path} passes middleware for admin (200/201)`, async () => {
      const res = await (request(adminApp) as any)[method.toLowerCase()](path).send({});
      expect([200, 201]).toContain(res.status);
    });
  }
});

describe("Unauthenticated user gets 401 on all write endpoints", () => {
  const anonApp = makeApp(null);

  for (const [method, path] of [...EDITOR_WRITE_ROUTES, ...ADMIN_ONLY_ROUTES]) {
    it(`${method} ${path} returns 401 for unauthenticated`, async () => {
      const res = await (request(anonApp) as any)[method.toLowerCase()](path).send({});
      expect(res.status).toBe(401);
    });
  }
});

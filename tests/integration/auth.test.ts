import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import session from "express-session";
import request from "supertest";
import { createMockStorage } from "./mock-storage";
import type { IStorage } from "../../server/storage";
import type { User } from "@shared/schema";

declare global {
  namespace Express {
    interface User {
      id: string;
    }
  }
}

vi.mock("../../server/email", () => ({
  sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/pdf-analyzer", () => ({
  analyzePDFBuffer: vi.fn(),
  analyzePDFText: vi.fn(),
}));

vi.mock("../../server/pdf-parse-compat", () => ({
  parsePDF: vi.fn(),
}));

let mockStorage: IStorage;

vi.mock("../../server/storage", () => ({
  get storage() { return mockStorage; },
}));

const { registerRoutes } = await import("../../server/routes");
const { hashPassword, comparePasswords } = await import("../../server/auth");

async function buildAuthApp(storage: IStorage) {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: "test-secret", resave: false, saveUninitialized: false }));

  const passport = await import("passport");
  const { default: LocalStrategy } = await import("passport-local");

  // Re-use the same strategy name but with fresh storage reference
  passport.default.use(
    "local",
    new LocalStrategy(async (username, password, done) => {
      try {
        const user = await storage.getUserByUsername(username);
        if (!user) return done(null, false, { message: "Invalid credentials" });
        const valid = await comparePasswords(password, user.password);
        if (!valid) return done(null, false, { message: "Invalid credentials" });
        done(null, user);
      } catch (e) {
        done(e);
      }
    })
  );

  passport.default.serializeUser((user: Express.User, done) => done(null, user.id));
  passport.default.deserializeUser(async (id: string, done) => {
    try {
      let user = await storage.getUser(id);
      if (!user) {
        await new Promise((r) => setTimeout(r, 75));
        user = await storage.getUser(id);
      }
      done(null, user ?? false);
    } catch (e) {
      done(e);
    }
  });

  app.use(passport.default.initialize());
  app.use(passport.default.session());

  const http = await import("http");
  const server = http.createServer(app);
  await registerRoutes(server, app);
  return app;
}

describe("Auth Routes", () => {
  let app: express.Express;

  beforeEach(async () => {
    mockStorage = createMockStorage();
    app = await buildAuthApp(mockStorage);
  });

  describe("POST /api/auth/register", () => {
    it("registers a new consultant user and returns 201", async () => {
      const res = await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "password123",
        userType: "consultant",
        agreedToTerms: true,
      });
      expect(res.status).toBe(201);
      expect(res.body.username).toBe("alice");
      expect(res.body.userType).toBe("consultant");
      expect(res.body.role).toBe("admin");
    });

    it("rejects duplicate username with 400", async () => {
      await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "password123",
        userType: "consultant",
        agreedToTerms: true,
      });
      const res = await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "differentPassword",
        userType: "consultant",
        agreedToTerms: true,
      });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain("already taken");
    });

    it("rejects invalid userType with 400", async () => {
      const res = await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "pass",
        userType: "superadmin",
        agreedToTerms: true,
      });
      expect(res.status).toBe(400);
    });

    it("does not return password in response", async () => {
      const res = await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "password123",
        userType: "consultant",
        agreedToTerms: true,
      });
      expect(res.status).toBe(201);
      expect(res.body.password).toBeUndefined();
    });

    it("registers a business user", async () => {
      const res = await request(app).post("/api/auth/register").send({
        username: "bob",
        password: "password123",
        userType: "business",
        companyName: "Acme Corp",
        agreedToTerms: true,
      });
      expect(res.status).toBe(201);
      expect(res.body.userType).toBe("business");
    });

    it("creates an organization for a new user", async () => {
      const res = await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "password123",
        userType: "consultant",
        agreedToTerms: true,
      });
      expect(res.status).toBe(201);
      expect(res.body.organizationId).toBeDefined();
    });

    it("rejects registration without terms acceptance with 400", async () => {
      const res = await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "password123",
        userType: "consultant",
      });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain("Terms of Service");
    });

    it("rejects registration with agreedToTerms: false with 400", async () => {
      const res = await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "password123",
        userType: "consultant",
        agreedToTerms: false,
      });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain("Terms of Service");
    });

    it("leaves a sign-up unverified when the beta is off", async () => {
      // Default test env: beta is off, so the normal email-verification flow applies.
      const res = await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "password123",
        userType: "business",
        companyName: "Blue Harbor Coffee",
        email: "alice@example.com",
        agreedToTerms: true,
      });
      expect(res.status).toBe(201);
      expect(res.body.emailVerified).toBe(false);
    });

    it("auto-verifies beta sign-ups so testers aren't locked out by the verification gate", async () => {
      // The closed beta has no outbound email; without auto-verify, the production
      // /api gate would 403 every data route for a new tester with no way to clear it.
      vi.stubEnv("BETA_MODE", "true");
      try {
        const res = await request(app).post("/api/auth/register").send({
          username: "betabob",
          password: "password123",
          userType: "business",
          companyName: "Blue Harbor Coffee",
          email: "bob@example.com",
          agreedToTerms: true,
        });
        expect(res.status).toBe(201);
        expect(res.body.emailVerified).toBe(true);
      } finally {
        vi.unstubAllEnvs();
      }
    });
  });

  describe("POST /api/auth/login", () => {
    beforeEach(async () => {
      await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "password123",
        userType: "consultant",
        agreedToTerms: true,
      });
    });

    it("logs in with valid credentials", async () => {
      const res = await request(app).post("/api/auth/login").send({
        username: "alice",
        password: "password123",
      });
      expect(res.status).toBe(200);
      expect(res.body.username).toBe("alice");
    });

    it("rejects invalid password with 401", async () => {
      const res = await request(app).post("/api/auth/login").send({
        username: "alice",
        password: "wrongpassword",
      });
      expect(res.status).toBe(401);
    });

    it("rejects unknown username with 401", async () => {
      const res = await request(app).post("/api/auth/login").send({
        username: "nobody",
        password: "password123",
      });
      expect(res.status).toBe(401);
    });
  });

  describe("GET /api/auth/me", () => {
    it("returns 401 when not authenticated", async () => {
      const res = await request(app).get("/api/auth/me");
      expect(res.status).toBe(401);
    });

    it("login response includes correct user data (session backbone)", async () => {
      await request(app).post("/api/auth/register").send({
        username: "alice",
        password: "password123",
        userType: "consultant",
        agreedToTerms: true,
      });
      const loginRes = await request(app).post("/api/auth/login").send({
        username: "alice",
        password: "password123",
      });
      // Login returns 200 with serialized user data
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.username).toBe("alice");
      expect(loginRes.body.role).toBe("admin");
      expect(loginRes.body.organizationId).toBeDefined();
      expect(loginRes.body.password).toBeUndefined();
    });
  });

  describe("POST /api/auth/logout", () => {
    it("returns success message on logout", async () => {
      const res = await request(app).post("/api/auth/logout");
      expect(res.status).toBe(200);
      expect(res.body.message).toContain("Logged out");
    });
  });

  describe("Password reset flow", () => {
    it("POST /api/auth/forgot-password always returns success message", async () => {
      await request(app).post("/api/auth/register").send({
        username: "alice@example.com",
        password: "password123",
        userType: "consultant",
        agreedToTerms: true,
      });
      const res = await request(app).post("/api/auth/forgot-password").send({
        username: "alice@example.com",
      });
      expect(res.status).toBe(200);
      expect(res.body.message).toContain("reset link");
    });

    it("forgot-password returns same message for unknown user (anti-enumeration)", async () => {
      const res = await request(app).post("/api/auth/forgot-password").send({
        username: "nonexistent@example.com",
      });
      expect(res.status).toBe(200);
      expect(res.body.message).toContain("reset link");
    });

    it("POST /api/auth/reset-password rejects invalid token", async () => {
      const res = await request(app).post("/api/auth/reset-password").send({
        token: "invalid-token",
        password: "newpassword123",
      });
      expect(res.status).toBe(400);
    });

    it("POST /api/auth/reset-password rejects short password", async () => {
      const res = await request(app).post("/api/auth/reset-password").send({
        token: "some-token",
        password: "short",
      });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain("8 characters");
    });
  });
});

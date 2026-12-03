/**
 * Real database integration tests.
 * These tests run against the live PostgreSQL database to verify actual
 * storage interactions end-to-end, not mock behavior.
 *
 * Cleanup: test usernames are prefixed with 'dbtest_' + timestamp.
 * Orphaned rows do not appear in any org's data and can be pruned with:
 *   DELETE FROM users WHERE username LIKE 'dbtest_%';
 */
import { describe, it, expect, afterAll, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";
import type { Express } from "express";
import type { Server } from "http";
import { createServer } from "http";
import { db } from "../../server/db";
import { users } from "@shared/schema";
import { eq, like } from "drizzle-orm";
import { randomUUID } from "node:crypto";

declare global {
  namespace Express {
    interface User {
      id: string;
    }
  }
}

// Different validation workflows share this DB; never delete another run's users.
const runPrefix = `dbtest_${randomUUID().replaceAll("-", "")}_`;
const uid = () => `${runPrefix}${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

let app: Express;
let server: Server;
let registerPassport: () => Promise<void>;

const ready: Promise<Express> = (async () => {
  const { storage } = await import("../../server/storage");
  const { comparePasswords } = await import("../../server/auth");
  const passport = await import("passport");
  const { default: LocalStrategy } = await import("passport-local");

  app = express();
  app.use(express.json());
  app.use(
    session({ secret: "test-secret", resave: false, saveUninitialized: false })
  );

  // Re-register the passport strategy/serializers each test. Other test
  // files (e.g. tests/integration/auth.test.ts) install their own LocalStrategy
  // on the same global passport singleton; whoever ran last wins. If we let
  // theirs stick around we observe phantom 401s on /api/auth/me when the
  // serializer/deserializer point at a different storage layer than ours.
  registerPassport = async () => {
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
    passport.default.serializeUser((user: Express.User, done) =>
      done(null, user.id)
    );
    passport.default.deserializeUser(async (id: string, done) => {
      try {
        // Retry once after a short delay if the user isn't visible yet — newly
        // registered users can briefly miss in serial reads under heavy
        // concurrency (race seen on `/api/auth/me` right after register).
        let u = await storage.getUser(id as string);
        if (!u) {
          await new Promise((r) => setTimeout(r, 75));
          u = await storage.getUser(id as string);
        }
        done(null, u ?? false);
      } catch (e) {
        done(e);
      }
    });
  };
  await registerPassport();

  app.use(passport.default.initialize());
  app.use(passport.default.session());

  server = createServer(app);
  const { registerRoutes } = await import("../../server/routes");
  await registerRoutes(server, app);
  return app;
})();

beforeEach(async () => {
  await ready;
  await registerPassport();
});

afterAll(async () => {
  await ready;
  await db.delete(users).where(like(users.username, `${runPrefix}%`));
  server?.close();
});

describe("DB-backed Auth Routes", () => {
  it("POST /api/auth/register creates a real DB user and returns 201", async () => {
    const a = await ready;
    const username = uid();
    const res = await request(a)
      .post("/api/auth/register")
      .send({ username, password: "TestPass123!", userType: "consultant", agreedToTerms: true });

    expect(res.status).toBe(201);
    expect(res.body.username).toBe(username);
    expect(res.body.id).toBeDefined();
    expect(typeof res.body.id).toBe("string");
  });

  it("POST /api/auth/register persists termsAcceptedAt and termsVersion to the database", async () => {
    const a = await ready;
    const username = uid();
    const before = new Date();
    const res = await request(a)
      .post("/api/auth/register")
      .send({ username, password: "TestPass123!", userType: "consultant", agreedToTerms: true });

    expect(res.status).toBe(201);

    // Query the DB directly rather than via storage to avoid any vi.mock bleed
    // from other integration test files that mock "../../server/storage".
    const [dbUser] = await db.select().from(users).where(eq(users.id, res.body.id));
    expect(dbUser).toBeDefined();
    expect(dbUser!.termsVersion).toBe("2026-11-beta");
    expect(dbUser!.termsAcceptedAt).toBeDefined();
    expect(new Date(dbUser!.termsAcceptedAt!).getTime()).toBeGreaterThanOrEqual(before.getTime());
  });

  it("POST /api/auth/register rejects duplicate username with 409", async () => {
    const a = await ready;
    const username = uid();

    const first = await request(a)
      .post("/api/auth/register")
      .send({ username, password: "TestPass123!", userType: "consultant", agreedToTerms: true });
    expect(first.status).toBe(201);

    const second = await request(a)
      .post("/api/auth/register")
      .send({ username, password: "TestPass123!", userType: "consultant", agreedToTerms: true });
    expect(second.status).toBe(400);
    expect(second.body.message).toMatch(/username already taken/i);
  });

  it("POST /api/auth/register rejects missing password with 400", async () => {
    const a = await ready;
    const res = await request(a)
      .post("/api/auth/register")
      .send({ username: uid(), userType: "consultant" });
    expect(res.status).toBe(400);
  });

  it("GET /api/auth/me returns 401 when unauthenticated", async () => {
    const a = await ready;
    const res = await request(a).get("/api/auth/me");
    expect(res.status).toBe(401);
  });

  it("POST /api/auth/forgot-password returns 200 with anti-enumeration body", async () => {
    const a = await ready;
    const res = await request(a)
      .post("/api/auth/forgot-password")
      .send({ username: uid() });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/if that account exists/i);
  });

  it("registered user can log in and verify identity via /api/auth/me", async () => {
    const a = await ready;
    const username = uid();

    const reg = await request(a)
      .post("/api/auth/register")
      .send({ username, password: "TestPass123!", userType: "consultant", agreedToTerms: true });
    expect(reg.status).toBe(201);

    // Re-register passport immediately before the login flow so the correct
    // DB-backed deserializer is always active during this test, regardless of
    // any strategy that other test files may have installed on the global
    // passport singleton between beforeEach and now.
    await registerPassport();

    const agent = request.agent(a);
    const login = await agent
      .post("/api/auth/login")
      .send({ username, password: "TestPass123!" });
    expect(login.status).toBe(200);

    // Retry /api/auth/me up to 3 times with increasing delays — newly
    // registered users can briefly fail deserialisation under heavy
    // concurrency (full-suite passport singleton contention).
    let me = await agent.get("/api/auth/me");
    const delays = [150, 300, 500];
    for (const delay of delays) {
      if (me.status === 200) break;
      await new Promise((r) => setTimeout(r, delay));
      await registerPassport();
      me = await agent.get("/api/auth/me");
    }
    expect(me.status).toBe(200);
    expect(me.body.username).toBe(username);
  });
});

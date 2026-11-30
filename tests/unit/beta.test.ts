import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { effectivePlanTier, isApprovedBetaEmail, isBetaMode, isDemoUsername, isProduction } from "../../server/beta";
import { createRateLimiter, protectBrowserWrites } from "../../server/request-protection";

afterEach(() => vi.unstubAllEnvs());

describe("closed beta configuration", () => {
  it("defaults production and development to free beta, but not tests", () => {
    vi.stubEnv("BETA_MODE", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(isBetaMode()).toBe(true);
    expect(isProduction()).toBe(true);
    expect(effectivePlanTier("free")).toBe("mainstream");
    vi.stubEnv("NODE_ENV", "development");
    expect(isBetaMode()).toBe(true);
    vi.stubEnv("NODE_ENV", "test");
    expect(isBetaMode()).toBe(false);
    vi.stubEnv("BETA_MODE", "true");
    expect(isBetaMode()).toBe(true);
  });
  it("retains paid tiers when beta is explicitly off and rejects unknown tiers", () => {
    vi.stubEnv("BETA_MODE", "false");
    expect(effectivePlanTier("tributary")).toBe("tributary");
    expect(effectivePlanTier("unknown")).toBe("free");
    expect(effectivePlanTier()).toBe("free");
  });
  it("requires exact approved addresses and defaults to closed", () => {
    vi.stubEnv("BETA_ALLOWED_EMAILS", "");
    expect(isApprovedBetaEmail("tester@example.com")).toBe(false);
    vi.stubEnv("BETA_ALLOWED_EMAILS", " Tester@Example.com, second@example.net ");
    expect(isApprovedBetaEmail("tester@example.com")).toBe(true);
    expect(isApprovedBetaEmail("other@example.com")).toBe(false);
    expect(isApprovedBetaEmail("tester@example.com.attacker.test")).toBe(false);
    expect(isDemoUsername(" DEMO-SMB ")).toBe(true);
    expect(isDemoUsername("demo-owner")).toBe(false);
  });
});

describe("request protection", () => {
  it("limits repeated requests and returns Retry-After", async () => {
    const app = express();
    app.post("/login", createRateLimiter(2, 60000), (_req, res) => res.sendStatus(200));
    expect((await request(app).post("/login")).status).toBe(200);
    expect((await request(app).post("/login")).status).toBe(200);
    const limited = await request(app).post("/login");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
  });
  it("blocks cross-origin writes but permits same-origin writes and reads", async () => {
    const app = express();
    app.use(protectBrowserWrites);
    app.all("/data", (_req, res) => res.sendStatus(200));
    expect((await request(app).post("/data").set("Host", "app.test").set("Origin", "https://evil.test")).status).toBe(403);
    expect((await request(app).post("/data").set("Sec-Fetch-Site", "cross-site")).status).toBe(403);
    expect((await request(app).post("/data").set("Origin", "not a url")).status).toBe(403);
    expect((await request(app).post("/data").set("Host", "app.test").set("Origin", "https://app.test")).status).toBe(200);
    expect((await request(app).get("/data").set("Origin", "https://evil.test")).status).toBe(200);
  });
});

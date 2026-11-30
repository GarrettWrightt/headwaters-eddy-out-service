import { describe, it, expect } from "vitest";
import { applyPlatformDefaults } from "../../server/platform-env";

describe("platform defaults", () => {
  it("uses Neon's POSTGRES_URL when DATABASE_URL is missing, and never overrides a set value", () => {
    const env: NodeJS.ProcessEnv = { POSTGRES_URL: "postgres://neon" };
    applyPlatformDefaults(env);
    expect(env.DATABASE_URL).toBe("postgres://neon");
    const set: NodeJS.ProcessEnv = { DATABASE_URL: "postgres://mine", POSTGRES_URL: "postgres://neon" };
    applyPlatformDefaults(set);
    expect(set.DATABASE_URL).toBe("postgres://mine");
  });

  it("derives APP_URL from Vercel: production domain in production, branch address in previews", () => {
    const prod: NodeJS.ProcessEnv = { VERCEL: "1", VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "headwaters.vercel.app", VERCEL_URL: "headwaters-abc.vercel.app" };
    applyPlatformDefaults(prod);
    expect(prod.APP_URL).toBe("https://headwaters.vercel.app");
    const preview: NodeJS.ProcessEnv = { VERCEL: "1", VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "headwaters-git-beta.vercel.app", VERCEL_URL: "headwaters-abc.vercel.app" };
    applyPlatformDefaults(preview);
    expect(preview.APP_URL).toBe("https://headwaters-git-beta.vercel.app");
  });

  it("leaves APP_URL alone off Vercel or when set", () => {
    const local: NodeJS.ProcessEnv = {};
    applyPlatformDefaults(local);
    expect(local.APP_URL).toBeUndefined();
    const set: NodeJS.ProcessEnv = { VERCEL: "1", VERCEL_URL: "x.vercel.app", APP_URL: "https://app.example.com" };
    applyPlatformDefaults(set);
    expect(set.APP_URL).toBe("https://app.example.com");
  });
});

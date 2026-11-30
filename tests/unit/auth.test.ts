/**
 * Unit tests for server/auth.ts.
 *
 * Covers the password hashing/comparison helpers and setupAuth's session/passport
 * wiring. setupAuth is exercised against a stubbed storage so we don't need a
 * real database. We also confirm that setupAuth refuses to start without the
 * SESSION_SECRET environment variable.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import passport from "passport";

vi.mock("../../server/storage", () => {
  const users = new Map<string, any>();
  const byUsername = new Map<string, any>();
  return {
    storage: {
      _users: users,
      _byUsername: byUsername,
      async getUser(id: string) {
        return users.get(id);
      },
      async getUserByUsername(username: string) {
        return byUsername.get(username);
      },
    },
  };
});

vi.mock("connect-pg-simple", () => ({
  default: () => class FakePgStore {
    constructor(_opts: unknown) {}
    on() {}
  },
}));

import { hashPassword, comparePasswords, setupAuth, sessionCookieOptions } from "../../server/auth";
import { storage as storageMod } from "../../server/storage";

const storage = storageMod as unknown as {
  _users: Map<string, any>;
  _byUsername: Map<string, any>;
};

beforeEach(() => {
  storage._users.clear();
  storage._byUsername.clear();
});

describe("hashPassword / comparePasswords", () => {
  it("hashPassword produces a hex.salt string", async () => {
    const hash = await hashPassword("hunter2");
    const [hex, salt] = hash.split(".");
    expect(hex).toMatch(/^[0-9a-f]+$/);
    expect(salt).toMatch(/^[0-9a-f]+$/);
    expect(hex.length).toBeGreaterThan(60);
  });

  it("hashPassword produces a different hash each time (random salt)", async () => {
    const a = await hashPassword("same-password");
    const b = await hashPassword("same-password");
    expect(a).not.toBe(b);
  });

  it("comparePasswords returns true for the matching password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(await comparePasswords("correct horse battery staple", hash)).toBe(true);
  });

  it("comparePasswords returns false for a wrong password", async () => {
    const hash = await hashPassword("alpha");
    expect(await comparePasswords("beta", hash)).toBe(false);
  });

  it("comparePasswords returns false when the stored value has no salt", async () => {
    expect(await comparePasswords("anything", "no-dot-here")).toBe(false);
  });

  it("comparePasswords returns false when the stored value is empty", async () => {
    expect(await comparePasswords("anything", "")).toBe(false);
  });
});

describe("setupAuth", () => {
  it("partitions HTTPS development-preview cookies while retaining production and local restrictions", () => {
    const env = process.env.NODE_ENV;
    const domain = process.env.REPLIT_DEV_DOMAIN;
    try {
      process.env.NODE_ENV = "development";
      process.env.REPLIT_DEV_DOMAIN = "example.replit.dev";
      expect(sessionCookieOptions()).toMatchObject({ sameSite: "none", secure: true, partitioned: true, httpOnly: true });
      process.env.NODE_ENV = "production";
      expect(sessionCookieOptions()).toMatchObject({ sameSite: "lax", secure: true, partitioned: false });
      process.env.NODE_ENV = "development";
      delete process.env.REPLIT_DEV_DOMAIN;
      expect(sessionCookieOptions()).toMatchObject({ sameSite: "lax", secure: false, partitioned: false });
    } finally {
      if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
      if (domain === undefined) delete process.env.REPLIT_DEV_DOMAIN; else process.env.REPLIT_DEV_DOMAIN = domain;
    }
  });
  it("aborts the process when SESSION_SECRET is missing", () => {
    const original = process.env.SESSION_SECRET;
    delete process.env.SESSION_SECRET;
    const exit = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`exited:${code ?? 0}`);
    }) as any);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const app = express();
      expect(() => setupAuth(app)).toThrow(/exited:1/);
      expect(errSpy).toHaveBeenCalled();
    } finally {
      exit.mockRestore();
      errSpy.mockRestore();
      if (original !== undefined) process.env.SESSION_SECRET = original;
    }
  });

  it("registers session, passport, and a working LocalStrategy", async () => {
    const original = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = "test-secret";
    try {
      const app = express();
      setupAuth(app);

      const password = await hashPassword("Secret123!");
      const user = {
        id: "user-1",
        username: "alice",
        password,
      };
      storage._users.set(user.id, user);
      storage._byUsername.set(user.username, user);

      const strategy = (passport as any)._strategy("local");
      expect(strategy).toBeDefined();

      // Successful auth path.
      const okResult: any = await new Promise((resolve, reject) => {
        strategy._verify("alice", "Secret123!", (err: any, u: any, info: any) => {
          if (err) reject(err);
          else resolve({ u, info });
        });
      });
      expect(okResult.u).toEqual(user);

      // Wrong password path.
      const badPwResult: any = await new Promise((resolve, reject) => {
        strategy._verify("alice", "WRONG", (err: any, u: any, info: any) => {
          if (err) reject(err);
          else resolve({ u, info });
        });
      });
      expect(badPwResult.u).toBe(false);
      expect(badPwResult.info?.message).toMatch(/invalid/i);

      // Unknown username path.
      const noUserResult: any = await new Promise((resolve, reject) => {
        strategy._verify("ghost", "x", (err: any, u: any, info: any) => {
          if (err) reject(err);
          else resolve({ u, info });
        });
      });
      expect(noUserResult.u).toBe(false);

      // Storage error path.
      const original = (storage as any)._byUsername.get;
      const map = (storage as any)._byUsername as Map<string, any>;
      const oldGet = map.get.bind(map);
      map.get = (() => { throw new Error("boom"); }) as any;
      try {
        const errResult: any = await new Promise((resolve) => {
          strategy._verify("alice", "x", (err: any, u: any) => resolve({ err, u }));
        });
        expect(errResult.err).toBeInstanceOf(Error);
      } finally {
        map.get = oldGet;
        void original;
      }

      // serializeUser → just user.id
      const serialized: any = await new Promise((resolve, reject) => {
        (passport as any).serializeUser(user, (err: any, id: any) => {
          if (err) reject(err);
          else resolve(id);
        });
      });
      expect(serialized).toBe("user-1");

      // deserializeUser known id
      const got: any = await new Promise((resolve, reject) => {
        (passport as any).deserializeUser("user-1", undefined, (err: any, u: any) => {
          if (err) reject(err);
          else resolve(u);
        });
      });
      expect(got).toEqual(user);

      // deserializeUser unknown id → false
      const missing: any = await new Promise((resolve, reject) => {
        (passport as any).deserializeUser("ghost", undefined, (err: any, u: any) => {
          if (err) reject(err);
          else resolve(u);
        });
      });
      expect(missing).toBe(false);

      // deserializeUser with storage error
      const oldGetUser = (storage as any)._users.get.bind((storage as any)._users);
      (storage as any)._users.get = () => { throw new Error("boom"); };
      try {
        const errResult: any = await new Promise((resolve) => {
          (passport as any).deserializeUser("user-1", undefined, (err: any, u: any) => resolve({ err, u }));
        });
        expect(errResult.err).toBeInstanceOf(Error);
      } finally {
        (storage as any)._users.get = oldGetUser;
      }
    } finally {
      if (original !== undefined) process.env.SESSION_SECRET = original;
      else delete process.env.SESSION_SECRET;
    }
  });
});

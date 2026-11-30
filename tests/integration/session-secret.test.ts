// Runs against the live PostgreSQL database in DATABASE_URL.
import { describe, it, expect, afterAll } from "vitest";
import { ensureSessionSecret } from "../../server/session-secret";
import { pool } from "../../server/db";

const original = process.env.SESSION_SECRET;
afterAll(async () => {
  if (original === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = original;
  await pool.end();
});

describe("stored session secret (live database)", () => {
  it("prefers the environment variable", async () => {
    process.env.SESSION_SECRET = "from-environment";
    expect(await ensureSessionSecret()).toBe("environment");
    expect(process.env.SESSION_SECRET).toBe("from-environment");
  });

  it("creates one secret in the database and reuses it on every start", async () => {
    delete process.env.SESSION_SECRET;
    expect(await ensureSessionSecret()).toBe("database");
    const first = process.env.SESSION_SECRET!;
    expect(first).toMatch(/^[0-9a-f]{96}$/);
    delete process.env.SESSION_SECRET;
    await Promise.all([ensureSessionSecret(), ensureSessionSecret()]);
    expect(process.env.SESSION_SECRET).toBe(first);
  });
});

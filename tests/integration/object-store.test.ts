// Runs against the live PostgreSQL database in DATABASE_URL (like db-routes.test.ts).
import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "crypto";
import { PostgresObjectClient } from "../../server/object-store";
import { LogoStorage } from "../../server/logo-storage";
import { pool } from "../../server/db";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG1sAAAAASUVORK5CYII=", "base64");
const keys: string[] = [];

afterAll(async () => {
  if (keys.length) await pool.query("DELETE FROM stored_objects WHERE key = ANY($1)", [keys]);
});

describe("PostgresObjectClient (live database)", () => {
  it("stores, overwrites, reads back and deletes binary objects", async () => {
    const client = new PostgresObjectClient();
    const key = `test/${randomUUID()}.bin`;
    keys.push(key);
    expect((await client.uploadFromBytes(key, Buffer.from([1, 2, 3]))).ok).toBe(true);
    expect((await client.uploadFromBytes(key, Buffer.from([4, 5]))).ok).toBe(true);
    const read = await client.downloadAsBytes(key);
    expect(read.ok && read.value).toEqual(Buffer.from([4, 5]));
    expect((await client.delete(key)).ok).toBe(true);
    expect((await client.downloadAsBytes(key)).ok).toBe(false);
  });

  it("round-trips an organization logo through LogoStorage", async () => {
    const orgId = randomUUID();
    const storage = new LogoStorage();
    const reference = await storage.upload(orgId, png);
    keys.push(`organization-logos/${orgId}/${reference.split("/").pop()}`);
    const image = await storage.read(orgId, reference);
    expect(image.type).toBe("png");
    expect(image.data).toEqual(png);
    await storage.remove(orgId, reference);
    await expect(storage.read(orgId, reference)).rejects.toThrow(/could not be loaded/);
  });
});

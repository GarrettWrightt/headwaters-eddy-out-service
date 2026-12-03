import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { mkdir, writeFile, unlink } from "fs/promises";
import { createMockStorage } from "./mock-storage";
import { mockAuthMiddleware, type TestUser } from "./test-helpers";
import type { IStorage } from "../../server/storage";

const bucket = vi.hoisted(() => ({
  objects: new Map<string, Buffer>(), uploadFails: false, readFails: false, deleteFails: false,
}));
vi.mock("../../server/object-store", () => ({
  PostgresObjectClient: class {
    async uploadFromBytes(key: string, bytes: Buffer) {
      if (bucket.uploadFails) return { ok: false, error: new Error("offline") };
      bucket.objects.set(key, Buffer.from(bytes));
      return { ok: true, value: null };
    }
    async downloadAsBytes(key: string) {
      const bytes = bucket.objects.get(key);
      return !bucket.readFails && bytes ? { ok: true, value: bytes } : { ok: false, error: new Error("unavailable") };
    }
    async delete(key: string) {
      if (bucket.deleteFails) return { ok: false, error: new Error("offline") };
      bucket.objects.delete(key);
      return { ok: true, value: null };
    }
  },
}));
let mockStorage: IStorage;
vi.mock("../../server/storage", () => ({ get storage() { return mockStorage; } }));
const { registerLogoRoutes } = await import("../../server/logo-routes");
const { LogoStorage } = await import("../../server/logo-storage");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG1sAAAAASUVORK5CYII=", "base64");
let orgId: string;
const sourceFiles: string[] = [];
function appFor(id: string | null = orgId, role = "admin") {
  const app = express();
  app.use(mockAuthMiddleware(id ? { id: "user", organizationId: id, role } as TestUser : null));
  registerLogoRoutes(app);
  return app;
}
const upload = (app = appFor(), bytes = png, contentType = "image/png") =>
  request(app).post("/api/organizations/logo").attach("logo", bytes, { filename: "untrusted.svg", contentType });
beforeEach(async () => {
  vi.stubEnv("BETA_MODE", "false");
  mockStorage = createMockStorage();
  bucket.objects.clear();
  bucket.uploadFails = bucket.readFails = bucket.deleteFails = false;
  orgId = (await mockStorage.createOrganization({ name: "Logo org" })).id;
  await mockStorage.updateOrganizationStripe(orgId, { planTier: "mainstream" });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const file of sourceFiles.splice(0)) await unlink(file).catch(() => {});
});

describe("private durable organization logos", () => {
  it("uploads bytes, serves privately, and survives a new app/storage instance with no local file", async () => {
    const result = await upload();
    expect(result.status).toBe(200);
    const url = result.body.logoUrl;
    expect(url).toContain(`/api/organizations/logo/${orgId}/`);
    expect(bucket.objects.size).toBe(1);
    const image = await request(appFor()).get(url);
    expect(image.status).toBe(200);
    expect(image.body).toEqual(png);
    expect(image.headers["cache-control"]).toBe("private, no-store");
    expect((await new LogoStorage().read(orgId, url)).data).toEqual(png);
  });

  it("rejects unauthenticated reads and other organizations, even with the exact URL", async () => {
    const { body } = await upload();
    expect((await request(appFor(null)).get(body.logoUrl)).status).toBe(401);
    const other = await mockStorage.createOrganization({ name: "Other" });
    expect((await request(appFor(other.id)).get(body.logoUrl)).status).toBe(404);
    expect((await request(appFor(other.id)).delete("/api/organizations/logo")).status).toBe(200);
    expect((await request(appFor()).get(body.logoUrl)).status).toBe(200);
    await expect(new LogoStorage().read(other.id, body.logoUrl)).rejects.toMatchObject({ status: 409 });
    await expect(new LogoStorage().remove(other.id, body.logoUrl)).rejects.toMatchObject({ status: 409 });
  });

  it.each(["editor", "viewer"])("prevents %s writes and migration", async (role) => {
    expect((await upload(appFor(orgId, role))).status).toBe(403);
    expect((await request(appFor(orgId, role)).delete("/api/organizations/logo")).status).toBe(403);
    expect((await request(appFor(orgId, role)).post("/api/organizations/logo/migrate")).status).toBe(403);
    expect(bucket.objects.size).toBe(0);
  });

  it("replaces and deletes the saved object and invalidates prior URLs", async () => {
    const first = (await upload()).body.logoUrl;
    const second = (await upload()).body.logoUrl;
    expect(first).not.toBe(second);
    expect(bucket.objects.size).toBe(1);
    expect((await request(appFor()).get(first)).status).toBe(404);
    expect((await request(appFor()).get(second)).status).toBe(200);
    expect((await request(appFor()).delete("/api/organizations/logo")).body.logoUrl).toBeNull();
    expect(bucket.objects.size).toBe(0);
    expect((await request(appFor()).get(second)).status).toBe(404);
  });

  it("preserves the old reference and bytes on upload or database failure", async () => {
    const first = (await upload()).body.logoUrl;
    bucket.uploadFails = true;
    expect((await upload()).status).toBe(503);
    bucket.uploadFails = false;
    const spy = vi.spyOn(mockStorage, "compareAndSetOrganizationLogo").mockRejectedValueOnce(new Error("db unavailable"));
    expect((await upload()).status).toBe(500);
    spy.mockRestore();
    expect((await mockStorage.getOrganization(orgId))!.logoUrl).toBe(first);
    expect(bucket.objects.size).toBe(1);
  });

  it("rejects a concurrent replacement and cleans up its unused object", async () => {
    const first = (await upload()).body.logoUrl;
    const spy = vi.spyOn(mockStorage, "compareAndSetOrganizationLogo").mockResolvedValueOnce(false);
    expect((await upload()).status).toBe(409);
    spy.mockRestore();
    expect(bucket.objects.size).toBe(1);
    expect((await mockStorage.getOrganization(orgId))!.logoUrl).toBe(first);
  });

  it("reports cleanup failure but revokes access after deletion", async () => {
    const first = (await upload()).body.logoUrl;
    bucket.deleteFails = true;
    const result = await request(appFor()).delete("/api/organizations/logo");
    expect(result.status).toBe(200);
    expect(result.body.warning).toContain("unused image");
    expect((await request(appFor()).get(first)).status).toBe(404);
  });

  it("fails explicitly on a storage read outage", async () => {
    const url = (await upload()).body.logoUrl;
    bucket.readFails = true;
    expect((await request(appFor()).get(url)).status).toBe(503);
  });

  it.each([
    [Buffer.from("<svg/>"), "image/svg+xml"],
    [Buffer.from("not an image"), "image/png"],
    [Buffer.alloc(5 * 1024 * 1024 + 1), "image/png"],
  ])("rejects unsupported, spoofed, and oversized uploads", async (bytes, mime) => {
    expect((await upload(appFor(), bytes, mime)).status).toBe(400);
    expect(bucket.objects.size).toBe(0);
  });

  it("reads legacy logos only for their owner and migrates without losing the original", async () => {
    await mkdir("uploads/logos", { recursive: true });
    const filename = `legacy-${crypto.randomUUID()}.png`;
    const file = `uploads/logos/${filename}`;
    sourceFiles.push(file);
    await writeFile(file, png);
    const legacy = `/${file}`;
    await mockStorage.updateOrganization(orgId, { logoUrl: legacy });
    expect((await request(appFor()).get(legacy)).body).toEqual(png);
    expect((await request(appFor(null)).get(legacy)).status).toBe(401);
    const other = await mockStorage.createOrganization({ name: "Other" });
    expect((await request(appFor(other.id)).get(legacy)).status).toBe(404);
    const migrated = await request(appFor()).post("/api/organizations/logo/migrate");
    expect(migrated.status).toBe(200);
    await unlink(file);
    expect((await request(appFor()).get(migrated.body.logoUrl)).body).toEqual(png);
    expect((await request(appFor()).get(legacy)).status).toBe(404);
  });

  it("preserves missing legacy references and reports a re-upload requirement", async () => {
    const legacy = "/uploads/logos/missing.png";
    await mockStorage.updateOrganization(orgId, { logoUrl: legacy });
    const migration = await request(appFor()).post("/api/organizations/logo/migrate");
    expect(migration.status).toBe(409);
    expect(migration.body.message).toContain("Upload it again");
    expect((await mockStorage.getOrganization(orgId))!.logoUrl).toBe(legacy);
    expect((await request(appFor()).get(legacy)).status).toBe(409);
  });

  it("never treats arbitrary file paths or URLs as logos", async () => {
    for (const reference of ["/etc/passwd", "/uploads/logos/../../package.json", "https://example.com/logo.png"]) {
      await expect(new LogoStorage().read(orgId, reference)).rejects.toMatchObject({ status: 409 });
    }
  });
});

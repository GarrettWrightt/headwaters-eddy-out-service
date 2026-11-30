import { Client } from "@replit/object-storage";
import { randomUUID } from "crypto";
import { readFile } from "fs/promises";
import path from "path";

export type LogoType = "png" | "jpg" | "gif" | "bmp";
export interface LogoImage { data: Buffer; type: LogoType }

export class LogoError extends Error {
  constructor(message: string, public status = 503) { super(message); }
}

export const LOGO_MIME_TYPES = ["image/png", "image/jpeg", "image/jpg", "image/gif", "image/bmp"];

export function detectLogoType(data: Buffer): LogoType | null {
  if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (data.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return "jpg";
  if (["GIF87a", "GIF89a"].includes(data.subarray(0, 6).toString())) return "gif";
  if (data.subarray(0, 2).toString() === "BM") return "bmp";
  return null;
}

export function isLegacyLogo(reference: string): boolean {
  return /^\/uploads\/logos\/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|bmp)$/.test(reference);
}

function objectKey(orgId: string, reference: string): string {
  const prefix = `/api/organizations/logo/${encodeURIComponent(orgId)}/`;
  const filename = reference.startsWith(prefix) ? reference.slice(prefix.length) : "";
  if (!/^[a-f0-9-]{36}\.(png|jpg|gif|bmp)$/.test(filename)) {
    throw new LogoError("Invalid logo reference for this organization. Replace or remove the logo.", 409);
  }
  return `organization-logos/${encodeURIComponent(orgId)}/${filename}`;
}

// Only the server uses the private bucket. No public object URLs or signed URLs
// are persisted; every browser read is checked against its session organization.
export class LogoStorage {
  constructor(private client = () => new Client()) {}

  async upload(orgId: string, data: Buffer): Promise<string> {
    const type = detectLogoType(data);
    if (!type || data.length > 5 * 1024 * 1024) throw new LogoError("Upload a JPG, PNG, GIF, or BMP image under 5 MB.", 400);
    const reference = `/api/organizations/logo/${encodeURIComponent(orgId)}/${randomUUID()}.${type}`;
    try {
      const result = await this.client().uploadFromBytes(objectKey(orgId, reference), data, { compress: false });
      if (!result.ok) throw result.error;
    } catch {
      throw new LogoError("Logo storage is unavailable. Check that a default App Storage bucket is connected, then retry.");
    }
    return reference;
  }

  async read(orgId: string, reference: string): Promise<LogoImage> {
    let data: Buffer;
    if (isLegacyLogo(reference)) {
      try {
        data = await readFile(path.join(process.cwd(), reference.slice(1)));
      } catch {
        throw new LogoError("The existing local logo is unavailable. Upload it again before generating a branded report.", 409);
      }
    } else {
      const key = objectKey(orgId, reference);
      try {
        const result = await this.client().downloadAsBytes(key);
        if (!result.ok) throw result.error;
        // The current SDK returns the GCS [Buffer] tuple (not a plain Buffer).
        data = Buffer.isBuffer(result.value) ? result.value : result.value[0];
      } catch {
        throw new LogoError("The saved logo could not be loaded. Retry or replace the logo in Organization settings.");
      }
    }
    const type = detectLogoType(data);
    if (!type || data.length > 5 * 1024 * 1024) throw new LogoError("The saved logo is not a supported image. Replace or remove it.", 409);
    return { data, type };
  }

  async remove(orgId: string, reference: string): Promise<void> {
    // Legacy files may be referenced by multiple organizations. Leave them intact;
    // they are never served unless the current organization's DB reference matches.
    if (isLegacyLogo(reference)) return;
    const key = objectKey(orgId, reference);
    try {
      const result = await this.client().delete(key, { ignoreNotFound: true });
      if (!result.ok) throw result.error;
    } catch {
      throw new LogoError("The unused logo could not be removed from storage.");
    }
  }
}

export const logoStorage = new LogoStorage();

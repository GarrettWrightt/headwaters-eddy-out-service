import { eq } from "drizzle-orm";
import { storedObjects } from "@shared/schema";

type Result<T> = { ok: true; value: T } | { ok: false; error: Error };

const fail = (err: unknown): { ok: false; error: Error } => ({
  ok: false,
  error: err instanceof Error ? err : new Error(String(err)),
});

/**
 * Minimal private object store backed by the app's Postgres database.
 * Mirrors the three calls LogoStorage used from the Replit App Storage client,
 * so any host with Postgres works without a separate bucket.
 */
export class PostgresObjectClient {
  private async db() {
    return (await import("./db")).db;
  }

  async uploadFromBytes(key: string, bytes: Buffer, _opts?: unknown): Promise<Result<null>> {
    try {
      const db = await this.db();
      const data = Buffer.from(bytes);
      await db
        .insert(storedObjects)
        .values({ key, data, size: data.length })
        .onConflictDoUpdate({ target: storedObjects.key, set: { data, size: data.length } });
      return { ok: true, value: null };
    } catch (err) {
      return fail(err);
    }
  }

  async downloadAsBytes(key: string): Promise<Result<Buffer>> {
    try {
      const db = await this.db();
      const [row] = await db.select().from(storedObjects).where(eq(storedObjects.key, key)).limit(1);
      if (!row) return fail(new Error("Object not found"));
      return { ok: true, value: Buffer.from(row.data) };
    } catch (err) {
      return fail(err);
    }
  }

  async delete(key: string, _opts?: { ignoreNotFound?: boolean }): Promise<Result<null>> {
    try {
      const db = await this.db();
      await db.delete(storedObjects).where(eq(storedObjects.key, key));
      return { ok: true, value: null };
    } catch (err) {
      return fail(err);
    }
  }
}

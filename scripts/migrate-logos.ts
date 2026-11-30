/**
 * Run on the instance that still has uploads/logos before replacing it:
 *   npx tsx scripts/migrate-logos.ts
 * Does not clear missing references or delete source files. Safe to retry.
 */
import { db, pool } from "../server/db";
import { organizations } from "../shared/schema";
import { like } from "drizzle-orm";
import { isLegacyLogo, logoStorage } from "../server/logo-storage";
import { saveDurableLogo } from "../server/logo-routes";

let failures = 0;
try {
  const rows = await db.select({ id: organizations.id, logoUrl: organizations.logoUrl })
    .from(organizations).where(like(organizations.logoUrl, "/uploads/logos/%"));
  for (const org of rows) {
    try {
      if (!org.logoUrl || !isLegacyLogo(org.logoUrl)) throw new Error("Unsupported legacy reference; replace manually.");
      const image = await logoStorage.read(org.id, org.logoUrl);
      await saveDurableLogo(org.id, org.logoUrl, image.data);
      console.log(`Migrated logo for organization ${org.id}`);
    } catch (error) {
      failures++;
      console.error(`Logo for organization ${org.id} was preserved but NOT migrated:`, error instanceof Error ? error.message : error);
    }
  }
  console.log(`Logo migration finished; ${failures} unresolved.`);
  if (failures) process.exitCode = 1;
} finally { await pool.end(); }

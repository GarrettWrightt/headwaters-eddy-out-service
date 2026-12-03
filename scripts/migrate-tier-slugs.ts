/**
 * migrate-tier-slugs.ts
 *
 * One-time migration: renames legacy planTier slugs in the `organizations` table
 * to the current slug set used by Stripe product metadata and the billing UI.
 *
 * Legacy slug          → New slug
 * -------------------------------------------
 * starter              → confluence
 * professional         → mainstream
 * consultant_standard  → tributary
 * consultant_unlimited → mainstream
 *
 * This script is IDEMPOTENT — re-running it is safe. Rows already carrying a
 * current slug (free, confluence, tributary, mainstream) are left untouched.
 *
 * Usage:
 *   DATABASE_URL=<connection-string> npx tsx scripts/migrate-tier-slugs.ts
 */

import { Pool } from "pg";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";

const MIGRATIONS: Array<{ from: string; to: string }> = [
  { from: "starter",              to: "confluence" },
  { from: "professional",         to: "mainstream"  },
  { from: "consultant_standard",  to: "tributary"   },
  { from: "consultant_unlimited", to: "mainstream"  },
];

async function migrateTierSlugs() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL must be set.");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool);

  try {
    console.log("=== Headwaters: tier-slug migration ===\n");

    let totalUpdated = 0;

    for (const { from, to } of MIGRATIONS) {
      const result = await db.execute(
        sql`UPDATE organizations SET plan_tier = ${to} WHERE plan_tier = ${from}`
      );
      const count = result.rowCount ?? 0;
      console.log(
        `  ${from.padEnd(24)} → ${to.padEnd(12)}  (${count} row${count === 1 ? "" : "s"} updated)`
      );
      totalUpdated += count;
    }

    console.log(`\nDone. ${totalUpdated} row${totalUpdated === 1 ? "" : "s"} updated in total.`);

    if (totalUpdated === 0) {
      console.log("(No legacy slugs found — migration was already applied or DB was clean.)");
    }
  } finally {
    await pool.end();
  }
}

migrateTierSlugs().catch((err) => {
  console.error("[migrate-tier-slugs] Failed:", err);
  process.exit(1);
});

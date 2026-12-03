import "../server/load-env";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { pushSchema } from "drizzle-kit/api";
import * as schema from "../shared/schema";

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL must be set.");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool, { schema });

  try {
    const { hasDataLoss, warnings, statementsToExecute, apply } =
      await pushSchema(schema, db);

    if (statementsToExecute.length === 0) {
      console.log("[db:push] No schema changes to apply.");
      return;
    }

    if (warnings.length > 0) {
      console.log("[db:push] Warnings:");
      for (const w of warnings) console.log("  - " + w);
    }

    if (hasDataLoss) {
      console.log(
        "[db:push] WARNING: schema sync includes data-loss statements (auto-approved, non-interactive mode):",
      );
      for (const s of statementsToExecute) console.log("  " + s);
    } else {
      console.log(
        `[db:push] Applying ${statementsToExecute.length} statement(s)...`,
      );
      for (const s of statementsToExecute) console.log("  " + s.replace(/\s+/g, " ").slice(0, 300));
    }

    await apply();
    console.log("[db:push] Schema sync complete.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[db:push] Failed:", err);
  process.exit(1);
});

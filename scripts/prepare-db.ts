// Runs database setup and seeding once, then exits. Used by the Vercel build
// (`npm run vercel-build`) so serverless functions skip it on every cold start.
import "../server/load-env";
import { ensureSessionSecret } from "../server/session-secret";
import { pool } from "../server/db";

(async () => {
  try {
    await ensureSessionSecret();
    const { runStartupTasks } = await import("../server/app");
    await runStartupTasks();
    console.log("[prepare-db] Database ready.");
    await pool.end();
    process.exit(0);
  } catch (err) {
    console.error("[prepare-db] Failed:", err);
    process.exit(1);
  }
})();

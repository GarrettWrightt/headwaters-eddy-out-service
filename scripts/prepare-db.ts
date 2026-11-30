// Runs database setup and seeding once, then exits. Used by the Vercel build
// (`npm run vercel-build`) so serverless functions skip it on every cold start.
import "../server/load-env";
import { runStartupTasks } from "../server/app";
import { pool } from "../server/db";

runStartupTasks()
  .then(async () => {
    console.log("[prepare-db] Database ready.");
    await pool.end();
    process.exit(0);
  })
  .catch((err) => {
    console.error("[prepare-db] Failed:", err);
    process.exit(1);
  });

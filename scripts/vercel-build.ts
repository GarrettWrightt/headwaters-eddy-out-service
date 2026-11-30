// Vercel build: database setup when it is configured, then the client and API bundles.
// Missing settings never fail the build; the deployed site reports what is missing
// (GET /api/health), and the next deploy after adding them runs the setup.
import { execSync } from "node:child_process";
import "../server/load-env"; // picks up POSTGRES_URL and Vercel's address when not set directly

const run = (cmd: string, env: NodeJS.ProcessEnv = process.env) =>
  execSync(cmd, { stdio: "inherit", env });

const missing = ["DATABASE_URL"].filter((k) => !process.env[k]);
if (missing.length) {
  console.warn(
    "\n[vercel-build] Skipping database setup: no database is connected to this environment.\n" +
      "[vercel-build] In Vercel, open Storage, create a Neon database, connect it to this project\n" +
      "[vercel-build] (tick Production and Preview), then redeploy.\n",
  );
} else {
  run("npm run db:push");
  run("npx tsx scripts/prepare-db.ts", { ...process.env, NODE_ENV: "production" });
}
run("npx tsx script/build-vercel.ts");

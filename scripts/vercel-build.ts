// Vercel build: database setup when it is configured, then the client and API bundles.
// Missing settings never fail the build; the deployed site reports what is missing
// (GET /api/health), and the next deploy after adding them runs the setup.
import { execSync } from "node:child_process";

const run = (cmd: string, env: NodeJS.ProcessEnv = process.env) =>
  execSync(cmd, { stdio: "inherit", env });

const missing = ["DATABASE_URL", "SESSION_SECRET"].filter((k) => !process.env[k]);
if (missing.length) {
  console.warn(
    `\n[vercel-build] Skipping database setup: ${missing.join(" and ")} not set for this environment.\n` +
      "[vercel-build] Add them under Settings -> Environment Variables (tick Production and Preview),\n" +
      "[vercel-build] connect a database under Storage -> Neon, then redeploy.\n",
  );
} else {
  run("npm run db:push");
  run("npx tsx scripts/prepare-db.ts", { ...process.env, NODE_ENV: "production" });
}
run("npx tsx script/build-vercel.ts");

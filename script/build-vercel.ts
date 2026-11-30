// Build for Vercel: the browser app to dist/public (served by Vercel's CDN) and
// the API to dist/vercel/server.cjs (loaded by the api/index.js function).
import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import { readFile, rm } from "fs/promises";

// Same bundling choice as script/build.ts: bundle these, leave the rest in node_modules
// (Vercel traces and ships the node_modules files the bundle requires).
const bundled = new Set([
  "connect-pg-simple", "date-fns", "drizzle-orm", "drizzle-zod", "express", "express-session",
  "memorystore", "multer", "nodemailer", "passport", "passport-local", "pg", "stripe", "ws", "xlsx",
  "zod", "zod-validation-error", "compression",
]);

async function main() {
  await rm("dist", { recursive: true, force: true });
  console.log("building client...");
  await viteBuild();

  console.log("building API function...");
  const pkg = JSON.parse(await readFile("package.json", "utf-8"));
  const deps = [...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {})];
  await esbuild({
    entryPoints: ["server/vercel.ts"],
    platform: "node",
    target: "node22",
    bundle: true,
    format: "cjs",
    outfile: "dist/vercel/server.cjs",
    define: { "process.env.NODE_ENV": '"production"' },
    external: [...deps.filter((d) => !bundled.has(d)), "pg-native", "@napi-rs/canvas"],
    logLevel: "info",
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

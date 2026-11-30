// Vercel serverless function entry. Bundled to dist/vercel/server.cjs by
// script/build-vercel.ts and loaded by api/index.js. Vercel serves the built
// browser app from dist/public; this function handles /api/* only.
// Database setup runs during the Vercel build (scripts/vercel-build.ts), not here.
import type { IncomingMessage, ServerResponse } from "http";

const REQUIRED = ["DATABASE_URL", "SESSION_SECRET"];
const missing = REQUIRED.filter((k) => !process.env[k]);

// Load the app only when configured: it refuses to start without these settings.
const ready = missing.length ? null : import("./app").then((m) => m.buildApp({ serveClient: false }));

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!ready) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      status: "not_configured",
      message: `Headwaters is deployed but missing ${missing.join(" and ")}. In Vercel: connect a database (Storage -> Neon), add the variables under Settings -> Environment Variables for Production and Preview, then redeploy.`,
      missing,
    }));
    return;
  }
  try {
    const app = await ready;
    return app(req as any, res as any);
  } catch (err) {
    console.error("[vercel] App failed to start:", err);
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ status: "error", message: "Headwaters failed to start. Check the function logs in Vercel." }));
  }
}

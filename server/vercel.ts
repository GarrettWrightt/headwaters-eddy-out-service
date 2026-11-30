// Vercel serverless function entry. Bundled to dist/vercel/server.cjs by
// script/build-vercel.ts and loaded by api/index.js. Vercel serves the built
// browser app from dist/public; this function handles /api/* only.
// Database setup runs during the Vercel build (scripts/vercel-build.ts), not here.
import "./load-env";
import type { IncomingMessage, ServerResponse } from "http";

// The site address comes from Vercel and the session secret from the database
// when not set (see platform-env.ts, session-secret.ts). Only the database is required.
const configured = Boolean(process.env.DATABASE_URL);

const ready = configured
  ? import("./session-secret")
      .then((m) => m.ensureSessionSecret())
      .then(() => import("./app"))
      .then((m) => m.buildApp({ serveClient: false }))
  : null;
ready?.catch(() => {}); // reported per request below

function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!ready) {
    return json(res, 503, {
      status: "not_configured",
      message: "Headwaters is deployed but has no database. In Vercel, open Storage, create a Neon database, connect it to this project (tick Production and Preview), then redeploy.",
      missing: ["DATABASE_URL"],
    });
  }
  try {
    const app = await ready;
    return app(req as any, res as any);
  } catch (err) {
    console.error("[vercel] App failed to start:", err);
    return json(res, 500, { status: "error", message: "Headwaters failed to start. Check the function logs in Vercel (Deployments, then Logs)." });
  }
}

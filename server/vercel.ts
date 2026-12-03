// Vercel serverless function entry. Bundled to dist/vercel/server.cjs by
// script/build-vercel.ts and loaded by api/index.js. Vercel serves the built
// browser app from dist/public; this function handles /api/* only.
// Database setup runs during the Vercel build (scripts/vercel-build.ts), not here.
import "./load-env";
import type { IncomingMessage, ServerResponse } from "http";
import { databaseSettingNames } from "./platform-env";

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
    const seen = databaseSettingNames(process.env);
    return json(res, 503, {
      status: "not_configured",
      message: seen.length
        ? `Headwaters is deployed but none of its database settings holds a postgres:// connection string. Found: ${seen.join(", ")}. In Vercel, check that the Neon connection is attached to this environment, then redeploy.`
        : `Headwaters is deployed but this ${process.env.VERCEL_ENV || ""} deployment has no database settings. In Vercel, open Storage, create a Neon database, connect it to this project (tick Production and Preview), then redeploy.`,
      environment: process.env.VERCEL_ENV || null,
      databaseSettingsFound: seen,
    });
  }
  try {
    const app = await ready;
    return app(req as any, res as any);
  } catch (err) {
    console.error("[vercel] App failed to start:", err);
    // The error message (not the stack) helps diagnose setup problems such as a rejected database login.
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return json(res, 500, { status: "error", message: "Headwaters failed to start.", error: detail.slice(0, 500) });
  }
}

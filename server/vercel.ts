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

type AppFn = (req: IncomingMessage, res: ServerResponse) => unknown;

let appPromise: Promise<AppFn> | null = null;

// Build the app once per instance. Startup reads the session secret from the
// database, and Neon scales its compute to zero when idle, so a cold start can
// briefly fail to connect. If startup rejects, forget the promise so the next
// request retries instead of this instance serving 500 for the rest of its life.
function initApp(): Promise<AppFn> {
  if (!appPromise) {
    appPromise = import("./session-secret")
      .then((m) => m.ensureSessionSecret())
      .then(() => import("./app"))
      .then((m) => m.buildApp({ serveClient: false }))
      .then((app) => app as unknown as AppFn);
    appPromise.catch(() => {
      appPromise = null;
    });
  }
  return appPromise;
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

// Startup failures are not always Error instances (a driver can reject with a
// plain object), so pull out a readable message instead of logging "[object Object]".
export function describeError(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  if (err && typeof err === "object") {
    const message = (err as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
    try {
      return JSON.stringify(err);
    } catch {
      /* fall through to String() */
    }
  }
  return String(err);
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!configured) {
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
    const app = await initApp();
    return app(req, res);
  } catch (err) {
    console.error("[vercel] App failed to start:", err);
    // The message (not the stack) helps diagnose setup problems such as a rejected
    // database login or a database that was briefly unreachable on a cold start.
    return json(res, 500, {
      status: "error",
      message: "Headwaters failed to start.",
      error: describeError(err).slice(0, 500),
    });
  }
}

// Vercel serverless function entry. Bundled to dist/vercel/server.cjs by
// script/build-vercel.ts and loaded by api/index.js. Vercel serves the built
// browser app from dist/public; this function handles /api/* only.
// Database setup runs during the Vercel build (scripts/prepare-db.ts), not here.
import type { IncomingMessage, ServerResponse } from "http";
import { buildApp } from "./app";

const ready = buildApp({ serveClient: false });

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await ready;
  return app(req as any, res as any);
}

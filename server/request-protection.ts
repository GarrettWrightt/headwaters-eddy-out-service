import type { RequestHandler } from "express";

/** Per-instance defense; use an upstream shared limiter before scaling the beta. */
export function createRateLimiter(max: number, windowMs: number): RequestHandler {
  const buckets = new Map<string, { count: number; until: number }>();
  return (req, res, next) => {
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.until <= now) buckets.delete(key);
    const key = req.ip || req.socket.remoteAddress || "unknown";
    const bucket = buckets.get(key) ?? { count: 0, until: now + windowMs };
    // Bound memory even if many different IPs hit a single instance.
    if (!buckets.has(key) && buckets.size >= 10000) {
      res.setHeader("Retry-After", Math.ceil(windowMs / 1000));
      return res.status(429).json({ message: "Too many requests. Please try again shortly." });
    }
    bucket.count++;
    buckets.set(key, bucket);
    if (bucket.count > max) {
      res.setHeader("Retry-After", Math.max(1, Math.ceil((bucket.until - now) / 1000)));
      return res.status(429).json({ message: "Too many requests. Please try again shortly." });
    }
    next();
  };
}

export const protectBrowserWrites: RequestHandler = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (req.get("sec-fetch-site") === "cross-site") {
    return res.status(403).json({ message: "Cross-site requests are not allowed." });
  }
  const origin = req.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== req.get("host")) {
        return res.status(403).json({ message: "Cross-site requests are not allowed." });
      }
    } catch {
      return res.status(403).json({ message: "Invalid request origin." });
    }
  }
  next();
};

/**
 * Fill in settings that a hosting platform already provides, so a Vercel + Neon
 * deploy needs no hand-entered database URL or site address. Values you set
 * yourself always win.
 *
 * - DATABASE_URL: Neon's Vercel integration also exposes the connection as POSTGRES_URL.
 * - APP_URL: Vercel's system variables give the production domain, or the
 *   branch/deployment address for previews.
 */
export function applyPlatformDefaults(env: NodeJS.ProcessEnv): void {
  if (!env.DATABASE_URL && env.POSTGRES_URL) env.DATABASE_URL = env.POSTGRES_URL;

  if (!env.APP_URL && env.VERCEL) {
    const host = env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL
      : env.VERCEL_BRANCH_URL || env.VERCEL_URL;
    if (host) env.APP_URL = `https://${host.replace(/^https?:\/\//, "")}`;
  }
}

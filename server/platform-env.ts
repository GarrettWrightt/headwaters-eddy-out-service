/**
 * Fill in settings that a hosting platform already provides, so a Vercel + Neon
 * deploy needs no hand-entered database URL or site address. Values you set
 * yourself always win.
 *
 * - DATABASE_URL: Neon's Vercel integration exposes the connection under several
 *   names, with an optional custom prefix (e.g. STORAGE_URL). Use the first
 *   pooled postgres:// URL found in any variable.
 * - APP_URL: Vercel's system variables give the production domain, or the
 *   branch/deployment address for previews.
 */
const PREFERRED = ["POSTGRES_URL", "DATABASE_POSTGRES_URL", "NEON_DATABASE_URL"];
const isPostgresUrl = (v?: string) => !!v && /^postgres(ql)?:\/\//i.test(v.trim());
const isUnpooled = (k: string) => /UNPOOLED|NON_POOLING|DIRECT/i.test(k);

export function findDatabaseUrl(env: NodeJS.ProcessEnv): string | undefined {
  for (const key of PREFERRED) if (isPostgresUrl(env[key])) return env[key];
  // Neon's custom prefix can produce any name (e.g. STORAGE_URL), so look at values, not names.
  const keys = Object.keys(env).filter((k) => isPostgresUrl(env[k])).sort((a, b) => a.length - b.length || a.localeCompare(b));
  const pooled = keys.find((k) => !isUnpooled(k));
  return env[pooled ?? keys[0] ?? ""];
}

/** Names (never values) of database-looking settings, for setup diagnostics. */
export function databaseSettingNames(env: NodeJS.ProcessEnv): string[] {
  return Object.keys(env)
    .filter((k) => isPostgresUrl(env[k]) || /DATABASE|POSTGRES|NEON|STORAGE|PGHOST/i.test(k))
    .sort();
}

export function applyPlatformDefaults(env: NodeJS.ProcessEnv): void {
  if (!env.DATABASE_URL) {
    const found = findDatabaseUrl(env);
    if (found) env.DATABASE_URL = found;
  }

  if (!env.APP_URL && env.VERCEL) {
    const host = env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL
      : env.VERCEL_BRANCH_URL || env.VERCEL_URL;
    if (host) env.APP_URL = `https://${host.replace(/^https?:\/\//, "")}`;
  }
}

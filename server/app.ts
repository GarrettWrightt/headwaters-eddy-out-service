import express, { type Request, Response, NextFunction } from "express";
import compression from "compression";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { setupAuth } from "./auth";
import { WebhookHandlers } from "./webhookHandlers";
import path from "node:path";
import { isBetaMode, isProduction } from "./beta";

// Validate required environment variables before anything else starts.
// This ensures the app fails fast with a clear message rather than crashing
// with a cryptic error later.
const REQUIRED_ENV_VARS = ["DATABASE_URL", "SESSION_SECRET"];

const missingVars = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
if (missingVars.length > 0) {
  console.error(
    `[FATAL] Missing required environment variables: ${missingVars.join(", ")}. ` +
    "Copy .env.example to .env (local) or set them in your host's environment settings."
  );
  process.exit(1);
}

if (!process.env.ANTHROPIC_API_KEY && !process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY) {
  console.warn("[startup] ANTHROPIC_API_KEY is not set. PDF import and the in-app assistant will return 503 until it is.");
}

export const app = express();
export const httpServer = createServer(app);

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

// CRITICAL: Stripe webhook routes must be registered BEFORE express.json()
// so the raw Buffer body is available for signature verification.
// Both /api/billing/webhook (canonical) and /api/stripe/webhook (legacy) are supported.
const stripeWebhookHandler = async (req: express.Request, res: express.Response) => {
  const signature = req.headers['stripe-signature'];
  if (!signature) {
    return res.status(400).json({ error: 'Missing stripe-signature header' });
  }
  const sig = Array.isArray(signature) ? signature[0] : signature;
  try {
    await WebhookHandlers.processWebhook(req.body as Buffer, sig);
    res.status(200).json({ received: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[Stripe Webhook] Error:', message);
    res.status(400).json({ error: 'Webhook processing failed' });
  }
};

// gzip responses: the factor library (~8 MB of JSON) compresses to under 200 KB.
app.use(compression());

app.post('/api/billing/webhook', express.raw({ type: 'application/json' }), stripeWebhookHandler);
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), stripeWebhookHandler);

app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));
setupAuth(app);

// Logo files (including legacy URLs) are served by authenticated logo routes.
// Never expose the runtime uploads directory as public static assets.

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      log(logLine);
    }
  });

  next();
});

/**
 * Database setup and seed data: idempotent table/column migrations, the factor
 * library, and (outside production) demo accounts. A long-running server runs
 * this at startup; on Vercel it runs once per deploy in the build step
 * (scripts/prepare-db.ts) so request handlers stay fast.
 */
export async function runStartupTasks() {
  // Push database schema and seed data
  const { db } = await import("./db");
  const { sql } = await import("drizzle-orm");
  const schema = await import("@shared/schema");
  
  // Create tables if they don't exist
  // Organizations table (multi-tenant)
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS organizations (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);

  // Invitations table
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS invitations (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id VARCHAR NOT NULL REFERENCES organizations(id),
      email TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'editor',
      token VARCHAR NOT NULL UNIQUE,
      invited_by VARCHAR,
      expires_at TIMESTAMP NOT NULL,
      accepted_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      username TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      user_type TEXT NOT NULL DEFAULT 'consultant',
      company_name TEXT,
      company_client_id VARCHAR
    )
  `);
  // Add new columns to existing users table if needed
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS user_type TEXT NOT NULL DEFAULT 'consultant'`);
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS company_name TEXT`);
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS company_client_id VARCHAR`);
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS organization_id VARCHAR`);
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'admin'`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS clients (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      industry TEXT,
      country TEXT,
      contact_email TEXT,
      contact_name TEXT,
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.execute(sql`ALTER TABLE clients ADD COLUMN IF NOT EXISTS organization_id VARCHAR`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS projects (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      client_id VARCHAR NOT NULL REFERENCES clients(id),
      name TEXT NOT NULL,
      reporting_period_start TEXT NOT NULL,
      reporting_period_end TEXT NOT NULL,
      baseline_year TEXT,
      methodology TEXT DEFAULT 'GHG Protocol Corporate Standard',
      status TEXT DEFAULT 'active',
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.execute(sql`ALTER TABLE projects ADD COLUMN IF NOT EXISTS organization_id VARCHAR`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS emission_factors (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      category TEXT NOT NULL,
      subcategory TEXT,
      scope INTEGER NOT NULL,
      scope_category TEXT,
      activity_type TEXT NOT NULL,
      unit TEXT NOT NULL,
      co2_factor REAL NOT NULL,
      ch4_factor REAL DEFAULT 0,
      n2o_factor REAL DEFAULT 0,
      co2e_factor REAL NOT NULL,
      region TEXT NOT NULL,
      country TEXT,
      source TEXT NOT NULL,
      source_year TEXT,
      methodology TEXT,
      is_market_based BOOLEAN DEFAULT false,
      is_location_based BOOLEAN DEFAULT true,
      gwp_source TEXT DEFAULT 'AR5',
      notes TEXT
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS emission_entries (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id VARCHAR NOT NULL REFERENCES projects(id),
      scope INTEGER NOT NULL,
      scope_category TEXT NOT NULL,
      description TEXT NOT NULL,
      activity_data REAL NOT NULL,
      activity_unit TEXT NOT NULL,
      emission_factor_id VARCHAR REFERENCES emission_factors(id),
      custom_emission_factor REAL,
      custom_factor_source TEXT,
      co2_emissions REAL,
      ch4_emissions REAL,
      n2o_emissions REAL,
      total_co2e REAL,
      percentage_split REAL,
      split_notes TEXT,
      cost REAL,
      cost_currency TEXT DEFAULT 'USD',
      data_quality TEXT DEFAULT 'measured',
      evidence_reference TEXT,
      notes TEXT,
      calculation_method TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id VARCHAR,
      project_id VARCHAR REFERENCES projects(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id VARCHAR,
      previous_value JSONB,
      new_value JSONB,
      user_id VARCHAR,
      ip_address TEXT,
      timestamp TIMESTAMP DEFAULT NOW(),
      notes TEXT
    )
  `);
  await db.execute(sql`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS organization_id VARCHAR`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS documents (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id VARCHAR REFERENCES projects(id),
      entry_id VARCHAR REFERENCES emission_entries(id),
      name TEXT NOT NULL,
      type TEXT,
      url TEXT,
      description TEXT,
      uploaded_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS reduction_targets (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id VARCHAR NOT NULL REFERENCES projects(id),
      target_year TEXT NOT NULL,
      baseline_year TEXT,
      baseline_emissions REAL,
      target_reduction_pct REAL,
      target_absolute_kg REAL,
      scope INTEGER,
      methodology TEXT,
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  // Add branding columns to organizations
  await db.execute(sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo_url TEXT`);
  await db.execute(sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS firm_name TEXT`);
  await db.execute(sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS report_preparer TEXT`);
  // Add branding columns to projects
  await db.execute(sql`ALTER TABLE projects ADD COLUMN IF NOT EXISTS report_title TEXT`);
  await db.execute(sql`ALTER TABLE projects ADD COLUMN IF NOT EXISTS preparer_name TEXT`);
  await db.execute(sql`ALTER TABLE projects ADD COLUMN IF NOT EXISTS inventory_boundary JSONB NOT NULL DEFAULT '{}'::jsonb`);
  // Add missing columns to emission_entries if they don't exist
  await db.execute(sql`ALTER TABLE emission_entries ADD COLUMN IF NOT EXISTS verification_status TEXT DEFAULT 'unverified'`);
  await db.execute(sql`ALTER TABLE emission_entries ADD COLUMN IF NOT EXISTS factor_snapshot JSONB`);
  await db.execute(sql`ALTER TABLE emission_entries ADD COLUMN IF NOT EXISTS gwp_source TEXT DEFAULT 'AR5'`);
  await db.execute(sql`ALTER TABLE emission_entries ADD COLUMN IF NOT EXISTS methodology_reference TEXT`);
  await db.execute(sql`ALTER TABLE emission_entries ADD COLUMN IF NOT EXISTS uncertainty_pct REAL`);
  // Add missing columns to documents if they don't exist
  await db.execute(sql`ALTER TABLE documents ADD COLUMN IF NOT EXISTS file_type TEXT`);
  await db.execute(sql`ALTER TABLE documents ADD COLUMN IF NOT EXISTS file_size INTEGER`);
  // Add email verification and password reset columns/tables
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false`);
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_token TEXT`);
  await db.execute(sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'users_verification_token_unique'
      ) THEN
        ALTER TABLE users ADD CONSTRAINT users_verification_token_unique UNIQUE (verification_token);
      END IF;
    END $$
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id VARCHAR NOT NULL REFERENCES users(id),
      token TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);

  // Data migration: assign existing users/clients/projects without org to a default org
  type RowWithId = { id: string };
  const orphanedUsersResult = await db.execute(sql`SELECT id FROM users WHERE organization_id IS NULL LIMIT 1`);
  const orphanedRows = (orphanedUsersResult as unknown as { rows: RowWithId[] }).rows ?? (orphanedUsersResult as unknown as RowWithId[]);
  if (orphanedRows.length > 0) {
    // Create a single default org for any pre-existing users
    const defaultOrgResult = await db.execute(sql`
      INSERT INTO organizations (id, name, created_at)
      VALUES (gen_random_uuid(), 'Default Organization', NOW())
      RETURNING id
    `);
    const defaultOrgRows = (defaultOrgResult as unknown as { rows: RowWithId[] }).rows ?? (defaultOrgResult as unknown as RowWithId[]);
    const defaultOrgId = defaultOrgRows[0]?.id;
    if (defaultOrgId) {
      await db.execute(sql`UPDATE users SET organization_id = ${defaultOrgId} WHERE organization_id IS NULL`);
      await db.execute(sql`UPDATE clients SET organization_id = ${defaultOrgId} WHERE organization_id IS NULL`);
      await db.execute(sql`UPDATE projects SET organization_id = ${defaultOrgId} WHERE organization_id IS NULL`);
      console.log(`[migration] Assigned ${orphanedRows.length} existing users to default org ${defaultOrgId}`);
    }
  }

  // Add Stripe billing columns to organizations
  await db.execute(sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT`);
  await db.execute(sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT`);
  await db.execute(sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan_tier TEXT DEFAULT 'free'`);
  await db.execute(sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS subscription_status TEXT DEFAULT 'inactive'`);

  // One-time grandfathering: when billing was first introduced, mark existing organizations
  // as 'active/starter' so pre-billing users aren't immediately locked out. This must run
  // EXACTLY ONCE per database. We use a sentinel row in audit_logs as the idempotency marker.
  // Subsequent restarts (or new orgs created later) will NOT be auto-activated.
  const sentinel = await db.execute(sql`
    SELECT 1 FROM audit_logs WHERE action = 'billing_grandfather_v1' LIMIT 1
  `);
  if ((sentinel.rows?.length ?? 0) === 0) {
    await db.execute(sql`
      UPDATE organizations SET plan_tier = 'confluence', subscription_status = 'active'
      WHERE (subscription_status IS NULL OR subscription_status = 'inactive')
        AND stripe_customer_id IS NULL
        AND stripe_subscription_id IS NULL
    `);
    await db.execute(sql`
      INSERT INTO audit_logs (entity_type, entity_id, action, new_value)
      VALUES ('system', 'billing', 'billing_grandfather_v1', '{"note":"one-time grandfathering of pre-billing organizations"}')
    `);
    console.log('[migration] Applied one-time billing grandfathering');
  }

  // Stripe: billing is off during the beta. When BETA_MODE=false, set STRIPE_SECRET_KEY,
  // STRIPE_PUBLISHABLE_KEY and STRIPE_WEBHOOK_SECRET, and point a Stripe webhook endpoint
  // at ${APP_URL}/api/billing/webhook (see README "Billing").
  if (!isBetaMode()) {
    const { isStripeConfigured } = await import('./stripeClient');
    if (!isStripeConfigured()) console.warn('[Stripe] BETA_MODE is off but STRIPE_SECRET_KEY is not set; billing endpoints will fail.');
  }

  // Seed emission factors
  const { seedDatabase } = await import("./seed");
  await seedDatabase();

  // Seed demo account + realistic demo data
  if (!isProduction()) {
    const { seedDemoData, seedSMBDemoData } = await import("./demo-seed");
    await seedDemoData();
    await seedSMBDemoData();
  }
}

let built: Promise<typeof app> | null = null;

/**
 * Register API routes and the error handler. With serveClient, also serve the
 * browser app (Vite in development, the built files otherwise). Vercel serves
 * the built files itself, so its function passes serveClient: false.
 */
export function buildApp({ serveClient }: { serveClient: boolean }): Promise<typeof app> {
  if (!built) {
    built = buildAppOnce(serveClient);
    // If startup fails (for example the database is briefly unreachable on a
    // cold start), forget the rejected promise so a later call retries instead
    // of returning the same failure for the life of the process.
    built.catch(() => {
      built = null;
    });
  }
  return built;
}

async function buildAppOnce(serveClient: boolean) {
  await registerRoutes(httpServer, app);

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    console.error("Internal Server Error:", err);

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message });
  });

  if (!serveClient) return app;

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.SERVE_BUILT_CLIENT === "true") {
    serveStatic(app, path.resolve(process.cwd(), "dist/public"));
    log("serving bundled preview client");
  } else if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  return app;
}

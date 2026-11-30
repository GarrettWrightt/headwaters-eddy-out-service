# Headwaters Carbon Accounting: architecture notes

> **Moved off Replit (Nov 2026).** These notes came from the Replit project.
> Where they mention Replit services, the code now works like this:
> - Stripe keys come from `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY`; webhooks are
>   verified with `STRIPE_WEBHOOK_SECRET` and Stripe's own signature check. There is no
>   `stripe-replit-sync` package and no `stripe` database schema; subscription details
>   come straight from the Stripe API.
> - Logos live in the `stored_objects` Postgres table, not a Replit App Storage bucket.
> - Claude calls read `ANTHROPIC_API_KEY` (model override: `HEADWATERS_AI_MODEL`).
> - Public URLs come from `APP_URL`; `REPLIT_DOMAINS` is no longer read.
> - The factor library was replaced (Nov 2026) with the traceable library in `data/factor-library/`
>   (4,500+ factors; see `scripts/factors/README.md`), and projects gained state/province and eGRID
>   subregion fields that drive automatic factor selection (`shared/locations.ts`). Mentions below of
>   DEFRA 2025, Open CEDA, IPCC defaults or 2,922 factors describe the earlier library.
> - Deployment: see README (Render blueprint, Dockerfile, CI workflow).


## Current launch instructions

See `BETA_LAUNCH.md` for the current launch configuration, enrollment rules,
preview access, verification commands, and prerequisites. Its beta-specific
instructions take precedence over the historical billing descriptions below.

## Overview

Headwaters Carbon Accounting is a professional GHG emissions tracking SaaS designed for sustainability consultants managing multiple clients and small to medium-sized businesses (SMBs) tracking their own carbon footprint. The project aims to provide a polished, credible, and demo-ready application for a venture competition, differentiating itself from spreadsheet-based solutions. The platform focuses on comprehensive GHG inventory management, reporting, and target setting, with advanced data entry and validation features.

## User Preferences

I prefer clear and concise communication. When making changes, please explain the reasoning and impact. I appreciate an iterative development approach and prefer to be asked before major architectural changes or feature implementations are undertaken. Do not make changes to `vite.config.ts`, `drizzle.config.ts`, or `package.json` without explicit instruction.

## System Architecture

The application is built with a React + Vite + TanStack Query + Wouter + Shadcn UI frontend and an Express + Drizzle ORM + PostgreSQL backend, running on port 5000.

**UI/UX Decisions:**
- Uses Shadcn UI for a consistent and polished component library.
- Offers both dark and light mode themes.
- Dashboard provides distinct views for consultants (client carousel) and SMBs (single-company view).
- **Visual direction ("Field Ledger"):** warm, human, homey feel rather than a generic/sterile look. Warm-paper background + forest-green palette (unchanged). Headings ("voice" type — page-level `h1`/`h2`, Radix `DialogTitle`, and any `.font-display` element) use a humanist serif (`Source Serif 4`, set as `--font-serif` in `client/src/index.css`, applied via a base-layer `h1, h2, .font-display` rule); dense/functional UI (CardTitle, labels, tables, body) stays clean sans (Inter). Cards/panels use soft, warm-tinted tactile shadows via the `.shadow-soft` / `.shadow-soft-lg` utilities (in `index.css`); the base `Card` component defaults to `shadow-soft`. Landing copy is plain-language and human (e.g. hero "Carbon accounting without the spreadsheet headache") instead of marketing/spec-dump phrasing.

**Technical Implementations:**
- **Data Entry:** Manual forms, CSV/Excel import wizard with smart auto-mapping and validation, and automated PDF import for data extraction. (User-facing copy avoids the term "AI"; the underlying PDF extraction still uses Claude — see External Dependencies.)
- **Add Entry method chooser (project detail):** The "Add Entry" button on `/projects/:id` opens a chooser (`client/src/components/quick-questions.tsx` + inline in `project-detail.tsx`) offering four paths: (1) **Answer a few questions** — an inline guided Q&A scoped to the current project, reusing the shared `SCOPE_STEPS`/`FACTOR_SOURCE` config in `client/src/lib/guided-questions.ts`; creates `dataQuality: "estimated"` entries via `POST /api/emission-entries`; (2) **Upload a spreadsheet (CSV/Excel)** and (3) **Scan a document (PDF)** — both navigate to `/import?project=<id>&mode=csv|pdf` with the project and tab preselected via query params (`useSearch`); (4) **Enter the details manually** — the existing full manual form.
- **Spreadsheet import (CSV + Excel):** `client/src/pages/import-data.tsx` parses both `.csv`/`.txt` (text) and `.xlsx`/`.xls` (via the `xlsx`/SheetJS library, first worksheet → header row + data rows through `aoaToRows`). Both feed the same auto-mapping, validation, and import pipeline. The import page reads `project` and `mode` query params to preselect the target project and the CSV/PDF tab.
- **Guided Data-Entry Wizard:** A step-by-step wizard at `/guided` for users who don't know where to start. Step 0 selects or quick-creates a project (auto-uses the business user's company client / first project where possible); Steps 1-3 ask plain-language questions segmented by Scope 1 (direct fuel/vehicles), Scope 2 (purchased electricity/heat), and Scope 3 (travel/waste/etc.). Answers create emission entries via `POST /api/emission-entries` using sensible default factors labeled "Headwaters guided estimate" with `dataQuality: "estimated"` so they can be refined later.
- **In-App Assistant ("Stream"):** A floating chat widget (user-facing copy avoids the term "AI") (`client/src/components/assistant-widget.tsx`, mounted app-wide in `AuthenticatedApp`) answers GHG-accounting and app-usage questions. Backed by `server/assistant.ts` (`getAssistantReply`, Claude `claude-sonnet-4-5`) via `POST /api/assistant/chat` (requireAuth, validates a 1-40 message array). The widget exports `openAssistant()` + `OPEN_ASSISTANT` event so other pages (Help, Training) can open it. Returns 503 when the model is unavailable.
- **Help & FAQ Center:** `/help` — searchable FAQ accordion covering carbon-accounting concepts and app features, with CTAs that open the in-app assistant or jump to Guided Setup.
- **Beta feedback:** A global Feedback button opens a small dialog on every public and signed-in route. Testers can submit a bug, idea, or general note with an optional reply email. `POST /api/feedback` sends plain-text email using the existing SMTP configuration; it is available before login/verification to report access problems, with same-origin checks, input limits, and throttling. Page context excludes query strings and fragments. Email failure is explicit and preserves the current-session draft; submissions are not persisted in the database.
- **Training Center:** `/training` — six self-paced learning modules (GHG basics, Scopes 1/2/3, using Headwaters, data collection) with per-module completion progress persisted in browser `localStorage`. Includes an "ask the assistant" CTA.
- **Raw Data Appendix:** `/appendix` — an on-demand, audit-ready view of the full raw emission-entry table, plus one-click CSV downloads that reuse the existing `GET /api/export-all` and `GET /api/audit-logs/export` endpoints.
- **Custom Emission Factors:** In addition to the built-in library, organizations can add their own factors. Schema adds `emissionFactors.organizationId` (nullable; NULL = global/shared) and `emissionFactors.isCustom`. `createCustomEmissionFactorSchema` validates input. Storage: `getEmissionFactors(orgId)` returns global + the org's custom factors, `createEmissionFactor`, and `deleteEmissionFactor(id, orgId)` (only deletes the org's own custom factors). Endpoints: `POST /api/emission-factors` (requireEditor), `DELETE /api/emission-factors/:id` (requireEditor). UI on `/emission-factors`: an "Add Custom Factor" dialog, a "Custom" badge, and delete (admin/editor only).
- **Emission Factor Management:** Extensive database (2,922+ factors from DEFRA 2025, Open CEDA, EPA 2025, eGRID2023, Ember, IPCC) with search and assignment capabilities. All emissions are stored in kgCO2e and auto-scale for display.
- **Reporting & Compliance:** Generates BlackRock-format GHG Reports, legal-defense-ready Audit Documents, and detailed CSV exports (GHG Protocol audit format, full audit trail). Supports both market-based and location-based Scope 2 reporting.
- **Report Branding & Customization:** Organizations can upload a logo (stored privately in Postgres), set a firm name, and set a default preparer name via `/settings/organization`. Logo reads are authenticated and checked against the current organization's saved reference; DOCX reports receive image bytes, not runtime file paths. Existing local references remain supported behind authentication, with an explicit migration action and missing-file warnings. See `LOGO_STORAGE.md` before republishing an instance with legacy logos. Projects can override the report title and preparer via Report Settings. Endpoints: `GET/PATCH /api/organizations/branding`, `POST/DELETE /api/organizations/logo`, `POST /api/organizations/logo/migrate`, `PATCH /api/projects/:id/report-settings`.
- **Data Quality:** Includes anomaly and duplicate detection, scope gap analysis, and evidence tracking with a four-stage verification status (Unverified to Assured).
- **Targets & Scenarios:** Allows setting SBTi-aligned reduction targets, progress tracking, and what-if scenario modeling.
- **Reduction & Planning Ideas (Feasibility Assessment):** A fully client-side advisory section on `/reduction-targets` (`client/src/lib/feasibility.ts` engine + UI in `client/src/pages/reduction-targets.tsx`). `generateFeasibilityAssessment(entries, location)` derives a grid-carbon profile from the project's client country (`clients.country`; lookup table of kgCO2e/kWh with low/moderate/high tiers, global-average fallback 0.45), then maps the project's actual emissions by `scopeCategory` to a library of reduction levers (renewable electricity, fleet EV, building efficiency, supplier engagement, waste diversion, travel reduction, etc.). Each lever's reduction % is location-adjusted (electrification levers pay off more on cleaner grids), producing per-lever `impactKg`, ranked recommendations with scope/feasibility/effort/timeframe badges, and a de-duplicated `totalPotentialKg` (best lever per category, capped at the footprint). No new backend route. Unit-tested in `tests/unit/feasibility.test.ts`.
- **CRUD Management:** Comprehensive management for clients, projects, and emission entries with cascade delete logic.
- **Organizations & Role-Based Permissions:** Multi-tenant architecture where each user belongs to an organization, ensuring data isolation. Role-based access control (`admin`, `editor`, `viewer`) with invite-based team management.
- **Email Verification & Password Reset:** Users receive a verification email after registration; unverified users see a persistent dismissible banner. Forgot-password flow sends a reset link via email (expires in 1 hour). Email delivery uses SendGrid SMTP via nodemailer (falls back to console logging when `SENDGRID_API_KEY` is not set).
- **Email Notifications:** Two workflow event notifications — (a) verification status change on emission entries sends an email to all org members who have that pref enabled; (b) report generated sends a confirmation to the requesting user. Preferences stored as `notificationPreferences` JSONB on the users table. Managed via `/settings/notifications` page (Bell icon in sidebar). A dedicated `PATCH /api/emission-entries/:id/verify` endpoint handles verification status updates and triggers notifications.
- **Audit Trail:** Full logging of every create, update, and delete operation with user, timestamp, and value snapshots.
- **Analytics Opt-out (GDPR):** Users can disable PostHog product analytics from `/settings/privacy`. Preference is persisted in browser `localStorage` under key `headwaters.analytics.optOut` and respected by `client/src/lib/analytics.ts` (calls `posthog.opt_out_capturing()` / `opt_in_capturing()` and short-circuits all `trackPageView` / `trackEvent` / `identifyAnalyticsUser` calls when opted out). Section 11 of the Privacy Policy links to this settings page.
- **Session Management:** Sessions are stored in PostgreSQL for persistence across server restarts.
- **Non-Interactive Schema Sync:** `npm run db:push` runs `tsx scripts/db-push.ts`, which calls `pushSchema` from `drizzle-kit/api` directly against the live DB. This bypasses the interactive prompts that vanilla `drizzle-kit push` raises (rename detection, "truncate this table?", etc.), so CI and automated environments can sync the schema without an attached TTY. All generated statements are auto-applied — including data-loss statements — equivalent to `drizzle-kit push --force`. Warnings and data-loss statements are logged to stdout. The script exits 0 with a "No schema changes to apply." message when the schema is already in sync. The `--force` flag on `npm run db:push --force` is consumed by npm itself; the script is always non-interactive.

**System Design Choices:**
- **Single Source of Truth:** `shared/schema.ts` defines all database tables, Zod schemas, and TypeScript types.
- **Clear Separation of Concerns:** Frontend pages, shared components, and backend logic (routes, storage, auth, data processing) are well-separated.
- **Idempotent Demo Accounts:** Demo accounts are re-seeded on login if data is missing, ensuring a consistent demo environment.

## Automated Testing

The project has full automated test coverage using **Vitest** for unit and integration tests.

**Running all tests:**
```
npx vitest run
```

**Test structure:**
- `tests/unit/calculations.test.ts` — 40 unit tests for pure emission calculation functions (CO2e math, GWP factors, market-based/location-based Scope 2, percentage splits, scope aggregation)
- `tests/unit/schema.test.ts` — 30 unit tests for Zod schema validation (user, client, project, emission entry, org schemas)
- `tests/integration/auth.test.ts` — Auth route integration tests (register, login, logout, password reset)
- `tests/integration/crud.test.ts` — CRUD integration tests for clients, projects, and emission entries with org-scoping and role checks

**Key files:**
- `server/calculations.ts` — Pure calculation utility functions extracted from routes for testability
- `tests/integration/mock-storage.ts` — In-memory IStorage mock for integration tests without database
- `tests/integration/test-helpers.ts` — Test utilities including mock auth middleware
- `vitest.config.ts` — Vitest configuration with path aliases

**Unit + Integration: 125 tests across 5 files (all passing)**
- `tests/integration/db-routes.test.ts` — 6 DB-backed tests that run against the live PostgreSQL database (real auth, session login/me, anti-enumeration). Cleans up after itself via `DELETE WHERE username LIKE 'dbtest_%'`.

### End-to-end tests (Playwright)
Playwright test files are located in `tests/e2e/` and cover three key user journeys:
- `tests/e2e/onboarding.test.ts` — Consultant registration → client → project → emission entry
- `tests/e2e/data-entry.test.ts` — Emission data entry, CSV import, entry search/filter
- `tests/e2e/report-generation.test.ts` — DOCX report download, CSV export, no-error assertion

**Running E2E tests** (requires Playwright browser binaries):
```
npx playwright test
```

> Note: Playwright Chromium binaries require installation (`npx playwright install chromium`) on first run. In constrained environments (Replit), the E2E test flows are also validated using the built-in browser testing tool.

### Coverage
Run `npx vitest run --coverage` (or trigger the registered `coverage` validation command) to produce coverage reports. The v8 provider writes:
- A text table to the terminal (per-file statements/branches/functions/lines + uncovered line numbers) so low-coverage areas are easy to spot
- HTML report at `coverage/index.html` for browsable per-file drill-down
- `coverage/lcov.info` and `coverage/coverage-summary.json` for tooling/CI ingestion

**Project target:** 80% statements/branches/functions/lines for every file in `server/**` and `shared/**`. `vitest.config.ts` sets `coverage.thresholds.perFile: true` with all four metrics at 80, so the coverage check fails the build if any single file drops below 80% on any metric — vitest prints an explicit `ERROR ... for <file>` line per gap, which makes low-coverage areas easy to spot. As tests are added, files will incrementally clear the 80% bar; today only `server/calculations.ts` and `server/middleware.ts` meet it, so a passing coverage run currently requires the rest of the suite to be filled in (see Task #48).

`reportOnFailure: true` ensures the per-file table still prints when individual tests fail. The `coverage/` directory is gitignored.

## External Dependencies

- **PostgreSQL:** Primary database for all application data, including user sessions. 
- **Stripe:** Subscription billing, configured through `STRIPE_*` environment variables; disabled while `BETA_MODE` is on. Organizations table stores `stripeCustomerId`, `stripeSubscriptionId`, `planTier`, and `subscriptionStatus`.
- **Claude AI (Anthropic):** Used for PDF analysis, specifically for extracting structured activity data from utility bills and invoices via the `claude-sonnet-4-5` model.
- **Nodemailer + SendGrid SMTP:** Used for transactional emails (email verification, password reset, and team invitations). Requires `SENDGRID_API_KEY` secret and optionally `EMAIL_FROM` env var. When `SENDGRID_API_KEY` is not set, invitation emails fall back to logging the invite URL to the server console and displaying the link in the UI for the admin to copy manually. To enable real email delivery for invitations, set the `SENDGRID_API_KEY` environment secret (see environment-secrets skill). The Resend connector was dismissed by the user; if switching to Resend in the future, add the integration via Replit's connector for `ccfg_resend_01K69QKYK789WN202XSE3QS17V` and update `server/email.ts`.
- **PostHog (product analytics):** Captures page views and product events (`project_created`, `client_created`, `emission_entry_created`, `report_generated`, `csv_imported`, `pdf_imported`). Initialized in `client/src/lib/analytics.ts` and called from `client/src/App.tsx`, `client/src/hooks/use-auth.ts`, and individual pages. Requires `VITE_POSTHOG_KEY` (project key, starts with `phc_`); optional `VITE_POSTHOG_HOST` defaults to `https://us.i.posthog.com`. User identification is hashed (SHA-256, 16 chars) for privacy; persistence is in-memory only.
- **Drizzle ORM:** Used for database interactions in the backend.
- **React:** Frontend library.
- **Vite:** Frontend build tool.
- **TanStack Query:** Data fetching and caching for the frontend.
- **Wouter:** Lightweight React router.
- **Shadcn UI:** UI component library.
- **Passport.js:** Authentication middleware.
- **connect-pg-simple:** PostgreSQL session store.
- **pdf-parse:** Used for basic PDF parsing (e.g., page count).
- **DEFRA 2025, Open CEDA 2025, EPA, IEA, IPCC:** External sources for emission factor data.

## Billing Architecture

- `server/stripeClient.ts` — Reads Stripe credentials from environment variables; exports `getUncachableStripeClient`, `getStripePublishableKey`, `getStripeSecretKey`, `getStripeWebhookSecret`.
- `server/webhookHandlers.ts` — Handles Stripe webhook events; verifies the signature with `stripe.webhooks.constructEvent`, then updates `organizations` table for checkout.session.completed, customer.subscription.updated/deleted, and invoice.payment_failed events.
- `server/index.ts` — Registers the `/api/stripe/webhook` route BEFORE `express.json()` middleware (required for raw body access), then initializes `runMigrations`, `getStripeSync`, `findOrCreateManagedWebhook`, and `syncBackfill` on startup.
- Billing API endpoints in `server/routes.ts`: `GET /api/billing/publishable-key`, `GET /api/billing/plans`, `GET /api/billing/subscription`, `POST /api/billing/create-checkout-session`, `POST /api/billing/create-portal-session`.
- Frontend pages: `client/src/pages/pricing.tsx` (public, full-page) and `client/src/pages/billing.tsx` (authenticated, sidebar layout at `/settings/billing`).
- Products seeded via `scripts/seed-products.ts`; run `npx tsx scripts/seed-products.ts` to create/update Stripe products.
- **⚠️ Pre-production migration required:** Before enabling billing in production, run `npx tsx scripts/migrate-tier-slugs.ts` against the production database. This one-time script migrates any legacy `planTier` slugs (`starter`, `professional`, `consultant_standard`, `consultant_unlimited`) to the current slug set (`confluence`, `tributary`, `mainstream`) that matches Stripe product metadata and billing/paywall logic. The script is idempotent — safe to re-run.
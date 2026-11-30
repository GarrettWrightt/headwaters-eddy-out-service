# Headwaters Carbon Accounting

A professional GHG emissions tracking SaaS for sustainability consultants
managing multiple clients and small-to-medium businesses (SMBs) tracking
their own carbon footprint. Built around the GHG Protocol and ISO 14064,
with 2,922+ verified emission factors (DEFRA 2025, Open CEDA, EPA 2025, eGRID2023, Ember, IPCC),
audit-ready reporting, multi-tenant org/role permissions, and Stripe
billing.

> Tagline: *Chart your path to a more sustainable stream.*

## Features

- **Scope 1, 2, 3 accounting** — all values stored in kgCO2e and auto-scaled
  to t / kt for display. Market-based and location-based Scope 2.
- **Emission factor library** — 2,922+ factors with cascading category →
  subcategory → factor selector and full source/GWP traceability.
- **Data entry** — manual forms, drag-drop CSV import wizard with smart
  column mapping, and Claude-powered PDF extraction for utility bills.
- **Reporting** — GHG Inventory Report (DOCX), legal-defense audit document,
  31-column GHG Protocol audit CSV, year-over-year comparison.
- **Targets & scenarios** — SBTi-aligned reduction targets, what-if
  scenario modeling, projection charts.
- **Data quality** — anomaly/duplicate detection, scope gap analysis,
  four-stage verification workflow with email notifications.
- **Multi-tenant** — organization isolation with `admin` / `editor` /
  `viewer` roles and invite-based team management.
- **Auth** — local email/password, email verification, password reset,
  session-backed (Postgres-stored) sessions.
- **Billing** — Stripe subscriptions (Starter / Professional, monthly &
  annual) via the Replit Stripe connector.

## Tech stack

- **Frontend:** React 18, Vite, TanStack Query v5, Wouter, Shadcn UI,
  Tailwind CSS, Recharts, PostHog (optional)
- **Backend:** Express 5, Drizzle ORM, PostgreSQL, Passport.js,
  connect-pg-simple, Nodemailer (SendGrid SMTP)
- **AI:** Anthropic Claude (`claude-sonnet-4-6`) for PDF extraction
- **Payments:** Stripe + `stripe-replit-sync`
- **Tests:** Vitest (unit + integration) and Playwright (e2e)

## Prerequisites

- Node.js 20+
- PostgreSQL 14+ (a hosted Neon database works out of the box)

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Create your local env file from the template and fill it in
cp .env.example .env
#    At minimum set DATABASE_URL and SESSION_SECRET. See `.env.example`
#    for the full list of supported variables.

# 3. Push the Drizzle schema to your database
npm run db:push

# 4. Start the dev server (Express + Vite on a single port — default 5000)
npm run dev
```

The app will be available at http://localhost:5000.

### Environment variables

See [`.env.example`](./.env.example) for the complete, documented list.
Highlights:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (required) |
| `SESSION_SECRET` | Express session signing key (required in prod) |
| `PORT` | HTTP port (default 5000) |
| `APP_URL` | Public URL used in email links |
| `SENDGRID_API_KEY` | SendGrid SMTP key; if unset, emails log to console |
| `EMAIL_FROM` | Sender address for transactional email |
| `AI_INTEGRATIONS_ANTHROPIC_API_KEY` | Anthropic key (auto-injected on Replit) |
| `VITE_POSTHOG_KEY` / `VITE_POSTHOG_HOST` | Optional product analytics |

Stripe credentials are fetched at runtime from the Replit connector API
using `REPL_IDENTITY` / `WEB_REPL_RENEWAL` / `REPLIT_CONNECTORS_HOSTNAME`.
Outside Replit, wire your own Stripe secrets into `server/stripeClient.ts`.

## Tests

```bash
# Unit + integration (Vitest)
npx vitest run

# Coverage report (HTML at coverage/index.html, lcov at coverage/lcov.info)
npx vitest run --coverage

# End-to-end (Playwright; install browsers once with `npx playwright install chromium`)
npx playwright test
```

Test layout:

- `tests/unit/` — pure-function unit tests (calculations, schemas, helpers)
- `tests/integration/` — Express route tests using an in-memory `IStorage`
  mock plus a small set of DB-backed tests against the live database
- `tests/e2e/` — Playwright user journeys (onboarding, data entry, reports)

## Free closed beta

The current release is a free, invitation-controlled beta: no payment card,
trial expiry, or automatic paid enrollment. See [BETA_LAUNCH.md](./BETA_LAUNCH.md)
for preview instructions, production signup/email configuration, verification
commands, and the remaining launch checklist. Billing implementation remains
in the repository but checkout is disabled during beta mode.

## Deployment

The repo is configured for Replit Autoscale deployments via `.replit`:

- Build: `npm run build`
- Start: `node dist/index.cjs`
- Port: `5000` (mapped to external `80`)

For other hosts, build with `npm run build` and run `npm start`. Make
sure all required environment variables from `.env.example` are set in
the production environment. For Replit-managed databases, publishing reviews
and applies the development-to-production schema changes; do not run development
schema-push commands against production.

## Project layout

```
client/      React + Vite frontend
server/      Express + Drizzle backend
shared/      Drizzle schemas, Zod schemas, shared types
scripts/     One-off scripts (db push, seed, post-merge)
script/      Build script (esbuild)
tests/       Vitest + Playwright suites
data/        Emission factor JSON (separately licensed — see data/LICENSE.md)
```

## License

MIT — see [`LICENSE`](./LICENSE).

The emission factor datasets under `data/` are licensed separately
(Open CEDA 2025 under CC BY-SA 4.0; DEFRA 2025 under the UK Open
Government Licence v3.0). See [`data/LICENSE.md`](./data/LICENSE.md).

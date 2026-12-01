# Headwaters Carbon Accounting

GHG emissions tracking for sustainability consultants who manage several
clients and for small and mid-sized businesses that track their own footprint.
Built by Eddy Out Sustainability Consulting around the GHG Protocol and
ISO 14064, with 4,500+ traceable emission factors (Emission Factors Hub 2026
with eGRID2024, UK DESNZ 2026, Canada ECCC 2026, Ember, US supply-chain spend
factors), location-based factor matching, audit-ready reporting and
multi-tenant permissions.

> *Chart your path to a more sustainable stream.*

This repository started as a Replit project. It now runs on any Node host with
PostgreSQL; nothing depends on Replit services.

## Why it is hard to switch away from

These are the differentiators, explained in-app on the **Why Headwaters** page (overview nav):

- **Supplier emissions network**: a supplier's answer is saved once and reusable on every client who buys from them. The network grows with every answer and a competitor starts from an empty list.
- **Anonymous industry benchmarking**: each signed-off inventory contributes an anonymized intensity figure (opt-in, no client names); any client is ranked against its industry across every Headwaters user.
- **Compliance deadline engine** (`/compliance`): track each client's filings (California SB 253/261, EU CSRD/VSME, CDP, UK SECR, IFRS S2) with a due date each and inbox reminders.
- **Assurance pack**: one-click readiness score, an evidence index CSV (every entry with its factor, source cell, checksum, evidence and sign-off), and an assurance PDF.
- **Connected feeds**: a per-project ingestion token any system can POST activity rows to.
- **Verifiable factor library, white-label branding, and the client portal** make the data trustworthy and the brand yours.

## Features

- **Scope 1, 2 and 3 accounting** in kgCO2e, with location- and market-based Scope 2
- **Emission factor library**: every factor names the publisher file, checksum, sheet and row it came from; plus custom factors
- **Location-based factors**: a project's country, US state (eGRID subregion) or Canadian province picks the matching factor automatically
- **Factor recommendation**: as you type an entry, Headwaters works out the method from your inputs
  (currency means spend-based, electricity means location-based with market-based handled by instruments,
  anything else is activity-based), ranks the library by what the factor is for, then location, unit and gas
  coverage, and shows the pick with its reasons, source cell, alternatives and the next-better data to collect.
  Well-to-tank rows are never offered as a main factor outside Category 3
- **Data entry**: manual forms, guided questions, CSV/Excel import with column
  mapping, and PDF utility-bill extraction (Claude)
- **Accounting import** (`/import/accounting`): upload a QuickBooks, Xero or any general-ledger export;
  Headwaters nets spend by account, suggests a Scope 3 category and spend factor with the reason,
  excludes payroll, taxes and financing, and flags utilities to enter as activity data instead
- **Reports**: GHG inventory report (DOCX), audit document, GHG Protocol audit CSV
- **White-label reports**: your logo, firm name, preparer and accent colour on the DOCX report, with an
  option to remove the Headwaters name entirely (Settings, Organization)
- **Disclosure PDFs**: a submission-ready, branded PDF per framework (or all at once) from the disclosure
  center, with the emissions table, Scope 3 categories, each datapoint's value and status, boundary
  decisions and data quality
- **Disclosure center** (`/projects/:id/disclosures`): one inventory mapped to California SB 253,
  EFRAG VSME, ESRS E1, IFRS S2 and CDP, with readiness per framework, intensity metrics
  (per revenue, employee and floor area) and CSV export per framework
- **Year-over-year comparison** (`/projects/:id/compare`): matches sources across two inventories and splits
  each change into an activity effect and an emission-factor effect, lists new and removed sources, and
  writes plain-language highlights for the client
- **Client portal**: invite a client's contacts from the client page; they get their own login showing
  that client's inventories by year, the change against last year, disclosure PDFs and open data requests.
  Portal accounts are denied every other API by default, see only their own client, and use no team seats
- **Client share links**: a read-only, branded summary of one inventory (totals, scopes, largest sources,
  Scope 3 categories, data quality, readiness, change versus last year) that a client opens without an
  account; links can expire, can be turned off, and count views. Evidence, notes and the audit trail stay private
- **Action inbox** (`/inbox`): one ranked list across all clients of answers to review, overdue and
  upcoming data requests, supplier responses, approvals waiting on you, base-year flags, expiring client
  links and stalled inventories; the sidebar badge counts the urgent ones
- **Consultant portfolio** (`/portfolio`): every client inventory on one sortable screen with footprint,
  scope mix, data quality, sign-off, framework readiness and intensity benchmarked against your other
  clients (by industry when three or more share one); exports to CSV. No data crosses organizations
- **Upgrade prompts**: on each project, the spend-based or estimated entries where better data moves the
  result most, with the specific data to ask for (kWh, passenger-km, tonne-km, tonnes, supplier emissions)
  and a one-click data or supplier request
- **Templates** (project → Reports → Templates): apply a starter setup (office-based firm, manufacturer,
  logistics) or one saved from your own projects: Scope 3 screening decisions, data requests and reduction
  ideas. Applying never overwrites what a project already has
- **Data collection** (`/projects/:id/data-collection`): assign each data item (bills, fuel records, GL
  export) to a person with a due date, from templates or your own; they answer through a link with no
  account, and Headwaters emails reminders 3 days before, on the day, and every 3 days after (up to 6).
  A daily Vercel Cron job (`vercel.json`) calls `/api/cron/reminders`, authorized by `CRON_SECRET`
- **Supplier data requests** (`/projects/:id/suppliers`): send a supplier a link (by email or copied) to a
  short VSME-aligned form, no account needed; their Scope 1, 2 and revenue figures are allocated by your
  spend share, or they give an allocation directly, and one click replaces the spend-based estimate
- **Scope 2 instruments**: register RECs, PPAs, green tariffs and supplier factors, checked against the
  GHG Protocol Scope 2 quality criteria; only qualifying MWh count toward the market-based total
- **Uncertainty ranges**: each entry's ± uncertainty (entered, or a default from its data quality score)
  combined by error propagation (IPCC Approach 1) into a 95% range and a GHG Protocol rating (high,
  good, fair, poor), shown on the project, client share page and disclosure PDF, with the biggest driver named
- **Data quality score**: each entry scored 1 to 5 from activity basis and factor fit, an emissions-weighted
  inventory score, and the entries to improve first
- **Category 3 calculator** (`/projects/:id/category-3`): well-to-tank emissions of every Scope 1 fuel
  (DESNZ factors, with unit conversion) and grid transmission and distribution losses (DESNZ in the UK;
  location-based emissions × loss rate elsewhere, flagged as an estimate); re-running replaces earlier
  automatic entries
- **Scope 3 screening** (`/projects/:id/scope3-screening`): all 15 categories with industry-based
  suggestions, the question to ask the client, typical methods and data sources, and the GHG Protocol
  relevance criteria; each answer is saved as a boundary decision with an audit-ready reason
- **Base-year recalculation check**: approval snapshots the totals; after a reopen, Headwaters compares
  live totals with the snapshot and flags changes above the project's significance threshold (default 5%),
  and re-approval records the restatement in the audit trail
- **Sign-off and locking**: a preparer submits, a different admin approves and locks the inventory;
  reopening needs a reason that goes to the audit trail
- **Data checks**: anomaly and duplicate checks, scope gap analysis, four-stage verification
- **Targets and scenarios**: SBTi-aligned targets, what-if modeling, reduction ideas
- **Reduction plan** (`/projects/:id/reduction-plan`): saved actions with abatement, capex, savings and
  lifetime; cost per tonne with capex annualized at a project discount rate (default 8%); a marginal
  abatement cost curve; coverage of each target; and starter actions sized from the inventory
- **Teams**: organizations with `admin` / `editor` / `viewer` roles and email invites
- **Beta tooling**: allow-listed sign-up, in-app feedback button, demo workspaces in development
- **Billing**: Stripe subscriptions, switched off during the free beta

## Emission factors and project location

**How many and how they are checked.** The library holds 5,296 source rows from six publishers, which the app
loads as 4,544 distinct published factors plus 81 AR6 refrigerant GWPs (6,644 rows, since some factors serve
two Scope 3 categories). `data/factor-library/verify_factors.py` re-reads every row from the publisher files
with independent code (5,296 of 5,296 match), and `tests/unit/factor-library-integrity.test.ts` checks every
app row against those library rows on each test run.


The library lives in `data/factor-library/` (publisher files plus extracted
factors) and is converted into the app's format by
`scripts/factors/convert_library.py`; see `scripts/factors/README.md` to update
it. On startup the server loads the current version and retires older library
factors. Factors that saved entries still use stay attached to those entries.

Each project has a **location**: country, then state or province for the US and
Canada, then (US only) an eGRID subregion. Headwaters uses it to pick factors:

| Project location | Electricity | Fuels, travel, waste |
|---|---|---|
| US state | eGRID2024 subregion for the state (pick the subregion where a state spans several; confirm by ZIP in EPA Power Profiler) | Emission Factors Hub 2026 (US) |
| US, no state | eGRID US average | Emission Factors Hub 2026 (US) |
| Canadian province | ECCC provincial consumption intensity | ECCC Canadian factors (provincial natural gas CO2) |
| United Kingdom | DESNZ 2026 | DESNZ 2026 |
| Other countries | Ember national grid average (lifecycle basis, labelled as such) | Offered from UK or US sources for review; not filled in automatically |

The automatic choice appears in the manual entry form ("Picked for this
project's location"), guided setup and quick questions, and ranks first in
factor search. Users can override it. Changing a project's location affects
new entries only; saved entries keep the factor they were calculated with.
The ranking rules are in `shared/locations.ts` and tested against the real
library in `tests/unit/locations.test.ts`.

## Stack

React 18 + Vite + TanStack Query + Wouter + shadcn/ui on the front end;
Express 5 + Drizzle ORM + PostgreSQL + Passport on the back end;
Vitest for tests. Organization logos live in Postgres, so the app needs no
file storage or bucket.

## Run it locally

You need Node.js 22 (20.12+ works) and PostgreSQL 14+.

```bash
npm install
```

```bash
cp .env.example .env
```

Edit `.env` and set at least `DATABASE_URL` and `SESSION_SECRET`. Then create
the tables and start the dev server:

```bash
npm run db:push
```

```bash
npm run dev
```

Open http://localhost:5000. On first start the server loads the factor library
and, outside production, two demo workspaces. Use **Development preview** on
the landing page to open either one (username `demo` or `demo-smb`, password
`headwaters2026`), or register a fresh account.

`npm run preview` serves the built client instead of Vite's dev modules, which
matches production more closely.

## Configuration

Scheduled reminders need `CRON_SECRET` (any long random string). On Vercel, Cron sends it automatically.


`.env.example` documents every variable. The ones that matter most:

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | Always |
| `SESSION_SECRET` | Always |
| `APP_URL` | Production: email links and Stripe redirects (exact HTTPS origin) |
| `BETA_MODE` | Free beta, on by default: billing off, all features unlocked |
| `BETA_ALLOWED_EMAILS` | Production sign-up allow list (comma-separated) |
| `ANTHROPIC_API_KEY` | PDF import and the in-app assistant; both return 503 without it |
| `SENDGRID_API_KEY` or `SMTP_USER` + `SMTP_PASS` | Real email delivery; otherwise emails print to the log |
| `EMAIL_FROM`, `FEEDBACK_EMAIL` | Sender address and feedback inbox |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | Billing, only when `BETA_MODE=false` |

## Deploy

Every option runs the same two steps at startup: `npm run db:push` to sync the
schema, then `node dist/index.cjs`. The health check lives at `/api/health`.

### Render (blueprint included)

1. In Render, choose **New → Blueprint** and pick this repository.
2. Render reads `render.yaml`, creates a Postgres database and a web service,
   and generates `SESSION_SECRET`.
3. Fill in the prompted values: `APP_URL`, `BETA_ALLOWED_EMAILS`,
   `ANTHROPIC_API_KEY`, and your email settings.
4. Point your domain (for example `app.headwatersreporting.com`) at the service
   and set `APP_URL` to match.

### Vercel (config included)

`vercel.json` serves the built browser app from Vercel's CDN and runs the API as
one serverless function (`api/index.js`, bundled from `server/vercel.ts`). The
build (`npm run vercel-build`) syncs the database schema and loads the factor
library before building, so requests never wait on setup.

On Vercel the app needs only a database. It reads the connection from
`DATABASE_URL` or Neon's `POSTGRES_URL`, takes its address from Vercel
(`APP_URL` is optional), and creates its session secret on first start, storing
it in the `app_secrets` table (`SESSION_SECRET` is optional; a set value wins).

1. In Vercel, **Add New → Project** and import this GitHub repository.
2. **Storage → Create Database → Neon**, connect it to the project with
   Production and Preview ticked, then **Redeploy**.
3. For sign-ups, add under **Settings → Environment Variables** (Production and
   Preview): `BETA_ALLOWED_EMAILS`, plus `SMTP_USER` + `SMTP_PASS` (or
   `SENDGRID_API_KEY`); optionally `EMAIL_FROM`, `FEEDBACK_EMAIL`,
   `ANTHROPIC_API_KEY`. Redeploy after changing variables.

`/api/health` on the deployed site reports `"status":"ok"` plus any setup
steps still missing. Without a database the build still succeeds and the site
explains what to connect.

Vercel limits to know: request bodies cap at 4.5 MB, so larger PDF or logo
uploads fail there; the first request after idle takes a few seconds (cold
start); request throttles are per function instance. Every deploy, previews
included, runs the schema sync against the database it is given, so point
preview deployments at a separate database (Neon creates a branch per preview
when you enable that option). Vercel's Hobby plan is for non-commercial use;
a business beta needs Pro.

### Docker (Fly.io, Railway, a VPS, anything that runs containers)

```bash
docker build -t headwaters .
```

```bash
docker run -p 5000:5000 --env-file .env headwaters
```

### Plain Node host

```bash
npm ci && npm run build
```

```bash
npm run db:push && npm start
```

`npm start` sets `NODE_ENV=production`, which disables demo accounts and
requires `APP_URL`, verified email and an allow-listed address to sign up.

### Billing (after the beta)

Set `BETA_MODE=false` and the three `STRIPE_*` variables. In the Stripe
dashboard, add a webhook endpoint at `${APP_URL}/api/billing/webhook` for
`checkout.session.completed`, `customer.subscription.created`,
`customer.subscription.updated`, `customer.subscription.deleted` and
`invoice.payment_failed`, and copy its signing secret into
`STRIPE_WEBHOOK_SECRET`. Create the products with
`npx tsx scripts/seed-products.ts`.

## Tests

CI (`.github/workflows/ci.yml`) runs all of these against a Postgres service on
every push and pull request.

```bash
npx tsc --noEmit --incremental false
```

```bash
npx vitest run
```

```bash
npm run build && node scripts/smoke-production.mjs
```

Vitest needs `DATABASE_URL` pointing at a database with the schema pushed; a
few integration tests use it directly and clean up after themselves.
`tests/e2e/` holds Playwright journeys.

## Free closed beta

See [BETA_LAUNCH.md](./BETA_LAUNCH.md) for the sign-up rules and the checklist
to finish before you invite testers.

## Project layout

```
client/      React + Vite front end
server/      Express + Drizzle back end
shared/      Drizzle tables, Zod schemas, shared types
scripts/     Schema push, Stripe product seeding, migrations, browser checks
script/      Production build (Vite + esbuild)
tests/       Vitest unit/integration suites and Playwright e2e
data/        Emission factor library and converted factors (separately licensed, see data/LICENSE.md)
marketing/   The original headwatersreporting.com landing page (static HTML)
docs/        Architecture notes carried over from the Replit project
```

## License

MIT, see [`LICENSE`](./LICENSE). The emission factor data under `data/` keeps
its publishers' licenses (CC BY 4.0, UK Open Government Licence v3.0, Open
Government Licence - Canada) and requires attribution; see
[`data/LICENSE.md`](./data/LICENSE.md).

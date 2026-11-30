# Headwaters Carbon Accounting — Project Context for Claude

## What This Is
A professional-grade carbon accounting SaaS platform called **Headwaters Carbon Accounting**, built for Eddy Out Sustainability Consulting. It serves two user types: **sustainability consultants** managing multiple client portfolios, and **small-to-medium businesses** tracking their own emissions.

Tagline: *"Chart your path to a more sustainable stream"* (river-themed — "eddy" as in a river eddy)

---

## Tech Stack
- **Frontend**: React + Vite + TanStack Query v5 + Wouter (routing) + Recharts + Shadcn UI + Tailwind CSS
- **Backend**: Express.js (v5) + Drizzle ORM + PostgreSQL (Neon)
- **Auth**: Passport.js (local strategy) + express-session + connect-pg-simple + crypto.scrypt for password hashing
- **Deployment**: Replit (port 5000, serves both API and frontend)

---

## Authentication & User Types

### Registration flow (2-step)
1. **Step 1**: Choose user type — "Sustainability Consultant" or "Business Owner"
2. **Step 2**: Account details (business users also enter company name)

### User types
| Type | Key Differences |
|------|----------------|
| `consultant` | Multi-client portfolio management, "Clients" in sidebar, "Client Portfolio" dashboard |
| `business` | Auto-created company client on signup, "My Company" in sidebar, "[Company] Emissions" dashboard |

### Users table schema
```sql
users (id VARCHAR PK, username TEXT UNIQUE, password TEXT, user_type TEXT DEFAULT 'consultant', company_name TEXT, company_client_id VARCHAR)
```

### Auth API
- `GET /api/auth/me` → `{ id, username, userType, companyName, companyClientId }`
- `POST /api/auth/register` → `{ username, password, userType, companyName? }`
- `POST /api/auth/login` → `{ username, password }`
- `POST /api/auth/logout`

---

## Database Schema (all tables)

```
users           — id, username, password, user_type, company_name, company_client_id
clients         — id, name, industry, country, contact_email, contact_name, notes, created_at
projects        — id, client_id, name, reporting_period_start, reporting_period_end, baseline_year, methodology, status, notes, created_at
emission_factors — id, category, subcategory, scope, scope_category, activity_type, unit, co2_factor, ch4_factor, n2o_factor, co2e_factor, region, country, source, source_year, methodology, is_market_based, is_location_based, gwp_source, notes
emission_entries — id, project_id, scope, scope_category, description, activity_data, activity_unit, emission_factor_id, custom_emission_factor, total_co2e, co2/ch4/n2o_emissions, data_quality, evidence_reference, verification_status, gwp_source, cost, cost_currency, notes, created_at, updated_at
audit_logs      — id, project_id, action, entity_type, entity_id, previous_value, new_value, user_id, ip_address, timestamp, notes
documents       — id, project_id, entry_id, name, type, url, description, uploaded_at
reduction_targets — id, project_id, target_year, baseline_year, baseline_emissions, target_reduction_pct, target_absolute_kg, scope, methodology, notes, created_at
```

---

## Emission Factor Database
**2,922 verified factors** across 16 sources:

| Source | Count | Coverage |
|--------|-------|----------|
| Open CEDA 2025 | 1,800 | Spend-based, 120 sectors × 15 countries (kgCO2e/USD) |
| DEFRA 2025 | 504 | UK: fuels, refrigerants, travel, freight, waste, materials, water, hotels |
| GHG Protocol Scope 2 | 9 | Renewables, RECs, PPAs, Green Tariffs |
| IPCC 2006 | 8 | Core stationary/mobile combustion |
| IPCC AR5 WG3 | 7 | Renewable energy lifecycle |
| IPCC AR5 | 5 | Refrigerant GWPs |
| IEA | 5 | Grid electricity (5 countries) |
| EPA + others | 11 | US/Canada/Australia/India/South Africa/Brazil/EU grids, residual mix |

**Scopes**: Scope 1 (193 factors), Scope 2 (33), Scope 3 (2,123)

---

## Key Features Built

### Core accounting
- Scope 1, 2, 3 emissions engine (all stored in kgCO2e)
- Market-based AND location-based Scope 2 methodology
- Cascading emission factor selector: Category → Subcategory → Factor
- GWP source tracking (AR4/AR5/AR6) per entry

### Smart unit formatting
`formatEmissions(kg)` auto-scales: `< 1000 kg → kgCO2e`, `1000–999999 → tCO2e`, `≥ 1M → ktCO2e`

### Data management
- CSV import wizard (drag-drop, smart column auto-mapping, row validation, batch insert)
- Data validation: z-score anomaly detection, duplicate detection, scope gap analysis
- Evidence tracking, verification readiness assessment

### Reporting & audit
- GHG Report page (per-project, BlackRock-style: Scope 1/2/3, methodology, appendix)
- Year-over-year comparison charts
- Enhanced CSV export (31 GHG Protocol audit columns)
- Full audit trail — every CRUD logged with previous/new value JSON snapshots

### Targets & planning
- Reduction targets: absolute or intensity-based, per scope
- What-if scenario modeling (renewable switch, fleet electrification, travel reduction)
- Progress tracking with projection charts

---

## Application Routes

### API
```
GET/POST /api/clients           PATCH/DELETE /api/clients/:id
GET/POST /api/projects          PATCH/DELETE /api/projects/:id
GET      /api/emission-factors  (paginated, filterable by scope/category/source/search)
GET/POST /api/emission-entries  DELETE /api/emission-entries/:id
GET      /api/audit-logs
GET/POST /api/documents         DELETE /api/documents/:id
GET/POST /api/reduction-targets DELETE /api/reduction-targets/:id
GET      /api/projects/:id/report        (CSV download)
GET      /api/projects/:id/audit-report  (CSV download)
GET      /api/export-all
GET      /api/audit-logs/export
```

### Frontend pages
```
/               → Landing (public) or Dashboard (authenticated)
/login          → Login page
/register       → 2-step registration
/clients        → Client list
/clients/:id    → Client detail
/projects       → Project list
/projects/:id   → Project detail
/projects/:id/ghg-report → Formatted GHG report
/emission-factors → Factor database browser
/audit-trail    → Full audit log
/reports        → Year-over-year comparison
/import         → CSV import wizard
/data-validation → Anomaly/duplicate/gap analysis
/reduction-targets → Targets + scenario modeling
/privacy        → Privacy policy (ISO 14064/GHG Protocol aligned)
```

---

## UI Design
- **Color scheme**: Teal/green primary (river-themed), Scope 1 = blue, Scope 2 = purple, Scope 3 = orange
- **Font**: Inter (UI), JetBrains Mono (numbers)
- **Dark/light mode**: Class-based toggle
- **Sidebar**: Shows different nav for business vs consultant users
- **Compliance badges**: GHG Protocol + ISO 14064 in sidebar footer

---

## File Structure
```
shared/schema.ts          — All DB schemas, Zod schemas, types, constants
server/db.ts              — Database connection
server/auth.ts            — Passport setup, scrypt password hashing
server/storage.ts         — IStorage interface + DatabaseStorage implementation
server/routes.ts          — All API routes with Zod validation + audit logging
server/seed.ts            — Seeds 2,922 emission factors on startup
server/index.ts           — Express setup, table creation, middleware
client/src/App.tsx        — Auth-aware routing (landing for unauth, app for auth)
client/src/hooks/use-auth.ts — Auth hook (user, login, register, logout, userType)
client/src/lib/utils.ts   — formatEmissions() and cn() utilities
client/src/pages/landing.tsx     — Marketing landing page
client/src/pages/login.tsx       — Login page
client/src/pages/register.tsx    — 2-step registration (user type picker)
client/src/pages/dashboard.tsx   — Main dashboard (user-type-aware)
client/src/components/app-sidebar.tsx — Sidebar (user-type-aware nav)
data/emission_factors.json       — Extracted DEFRA + CEDA factors
```

---

## Recent Session Changes (March 2026)
1. **Rebranded** from "Eddy Out Carbon Accounting" → **"Headwaters Carbon Accounting"** (river-themed)
2. **Added authentication**: register, login, logout (session-based, scrypt hashing)
3. **Two user types**: Consultant (multi-client) and Business (self-service, single company)
4. **Two-step registration**: Role picker first, then account details tailored to chosen role
5. **Business users**: auto-create company client on signup, redirect to own workspace
6. **User-type-aware UI**: Sidebar nav, dashboard titles, and language differ per type
7. **Landing page**: Inclusive messaging for both consultants and businesses
8. **Smart unit scaling**: formatEmissions() auto-scales kg → t → kt based on magnitude
9. **Modern dashboard**: Scope breakdown cards, pie chart, verification tracker, portfolio table


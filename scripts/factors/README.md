# Headwaters — Open Emission Factor Ingestion

Pulls every **openly-licensed** emission factor across Scopes 1/2/3 into your
Postgres, normalized to one schema, deduped against your existing 2,300 rows.
Newer factor years automatically replace older ones.

## Sources included (all safe to use & redistribute)

| Source | Coverage | License | Safe? |
|--------|----------|---------|-------|
| DEFRA / DESNZ 2025 | UK, all 3 scopes, ~4,000 factors | Open Government Licence v3.0 | ✅ free commercial use, attribution required |
| EPA GHG Emission Factors Hub 2025 | US, all 3 scopes | Public Domain (US federal) | ✅ |
| EPA eGRID2023 | US grid electricity, 27 subregions | Public Domain | ✅ |
| Ember | Global electricity, 193 countries | CC-BY 4.0 | ✅ attribution required |
| IPCC EFDB | Fundamental fuel/process factors | Free use, attribution | ✅ (off by default) |

**Deliberately EXCLUDED: IEA Emissions Factors.** Not CC-licensed — you may not
redistribute it inside Headwaters. Leaving it out is what keeps you out of trouble.

> Attribution is the one obligation that spans almost all of these. Every row
> carries `source`, `source_url`, `license`, and `published_year`, so your
> exports are audit/CSRD-clean automatically. Don't strip those columns.

## Setup

1. `npm install` (installs pg, xlsx, csv-parse, express)
2. Set `DATABASE_URL` in Replit Secrets (your Neon connection string).
3. Run the schema: paste `schema.sql` into the Neon SQL console.
4. **Backfill your existing 2,300 rows** so dedup can see them:
   - In `backfill.js`, set `EXISTING_TABLE` and the `COLS` map to your real table/column names.
   - `npm run backfill`
5. Download the source files into `/data` (filenames are in `sources/registry.js`,
   each with a `download_note`). DEFRA + EPA + eGRID are the core three.
6. **`npm run validate`** — parses every file WITHOUT touching the database and
   reports row counts + a sample. If a column moved, you get a clear error here
   naming the file and the headers it saw. Fix, re-run, repeat until all green.
7. `npm run ingest`

Output tells you how many were inserted vs. skipped (dupes or older years).

## No more manual column-checking

The parsers now **auto-detect columns by pattern** instead of relying on exact
names, so DEFRA's and EPA's yearly header reshuffles no longer silently break
the load. If a column truly can't be found, the parser throws an error naming
the file, the sheets it saw, and what to look for — and `validate.js` surfaces
that before you ever touch the database. This was tested against files with
deliberately renamed columns (e.g. EPA "kg CO2 per unit" vs "kg CO2e") and
resolves them correctly.

## eGRID by state

- `egrid-routes.js` — mount on your Express app. `/egrid/state/:state` returns the
  subregion(s); `/egrid/factor/:subregion` returns the factor row.
- `EgridStatePicker.jsx` — React component. State with one subregion resolves
  instantly; multi-subregion states (TX, NY, PA, CA edges, etc.) prompt the user
  to pick. See `sources/egrid-state-map.js` for the full mapping.

## Notes that will save you a headache

- **Parser column names auto-detect.** DEFRA and EPA reshuffle their spreadsheet
  columns most years; the parsers match columns by pattern and fail loudly (via
  `validate.js`) if they can't, so you never get a silent empty load.
- **State→subregion is an approximation.** EPA publishes no official crosswalk.
  For single-facility precision, confirm by ZIP with EPA Power Profiler.
- **Dedup excludes year on purpose** so DEFRA 2024 vs 2025 collide and the newer
  wins. If you'd rather keep history, change the rule in `ingest.js` (remove the
  `WHERE EXCLUDED.published_year >= emission_factors.published_year` clause).

-- ============================================================
-- Headwaters emission factor schema
-- Run ONCE in your Neon / Replit Postgres console.
-- Safe to re-run: everything uses IF NOT EXISTS.
-- ============================================================

CREATE TABLE IF NOT EXISTS emission_factors (
    id              BIGSERIAL PRIMARY KEY,

    -- What the factor measures
    activity        TEXT NOT NULL,            -- e.g. "Diesel (average biofuel blend)"
    category        TEXT,                     -- e.g. "Fuels", "Electricity", "Freight"
    scope           SMALLINT,                 -- 1, 2, or 3
    scope3_category SMALLINT,                 -- 1-15, NULL if not scope 3

    -- The number
    factor          NUMERIC NOT NULL,
    unit            TEXT NOT NULL,            -- e.g. "kgCO2e/litre"
    gas             TEXT DEFAULT 'CO2e',      -- CO2e, CO2, CH4, N2O
    gwp_version     TEXT,                     -- "AR4", "AR5", "AR6"

    -- Geography & time
    region          TEXT DEFAULT 'GLOBAL',    -- ISO country code, US state, or eGRID subregion
    egrid_subregion TEXT,                     -- e.g. "CAMX", NULL unless eGRID
    published_year  SMALLINT NOT NULL,

    -- Provenance (REQUIRED for open-license compliance & audit)
    source          TEXT NOT NULL,            -- "DEFRA","EPA","eGRID","Ember","IPCC"
    source_version  TEXT,                     -- "2025","eGRID2023"
    source_url      TEXT NOT NULL,
    license         TEXT NOT NULL,            -- "OGL-v3.0","Public Domain","CC-BY-4.0"

    -- Dedup key
    dedup_hash      TEXT NOT NULL,

    created_at      TIMESTAMPTZ DEFAULT now(),
    updated_at      TIMESTAMPTZ DEFAULT now(),

    UNIQUE (dedup_hash)
);

CREATE INDEX IF NOT EXISTS idx_ef_activity ON emission_factors (lower(activity));
CREATE INDEX IF NOT EXISTS idx_ef_scope    ON emission_factors (scope);
CREATE INDEX IF NOT EXISTS idx_ef_region   ON emission_factors (region);
CREATE INDEX IF NOT EXISTS idx_ef_source   ON emission_factors (source);
CREATE INDEX IF NOT EXISTS idx_ef_egrid    ON emission_factors (egrid_subregion);

-- If your existing 2,300 rows live in a different table, you do NOT need to
-- move them. Instead run backfill.js (included) to add a dedup_hash column to
-- that table using the SAME hash formula, so new ingests can see and dedup
-- against them. Talk to Replit about pointing backfill.js at your table name.

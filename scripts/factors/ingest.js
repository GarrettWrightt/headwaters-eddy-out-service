import pg from "pg";
import { SOURCES, ENABLED } from "./sources/registry.js";
import { PARSERS } from "./sources/parsers.js";
import { makeDedupHash } from "./dedup.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

// Upsert rule: NEWER published_year replaces older (your choice).
// dedup_hash excludes year, so same-activity rows collide and the WHERE clause
// only overwrites when the incoming year is >= the stored year.
const UPSERT = `
INSERT INTO emission_factors
  (activity, category, scope, scope3_category, factor, unit, gas, gwp_version,
   region, egrid_subregion, published_year, source, source_version, source_url,
   license, dedup_hash)
VALUES
  ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
ON CONFLICT (dedup_hash) DO UPDATE SET
  factor         = EXCLUDED.factor,
  unit           = EXCLUDED.unit,
  gwp_version    = EXCLUDED.gwp_version,
  published_year = EXCLUDED.published_year,
  source_version = EXCLUDED.source_version,
  source_url     = EXCLUDED.source_url,
  license        = EXCLUDED.license,
  updated_at     = now()
WHERE EXCLUDED.published_year >= emission_factors.published_year;
`;

async function run() {
  const summary = { inserted: 0, updated: 0, skipped: 0, byparse: {} };

  for (const [key, src] of Object.entries(SOURCES)) {
    if (!ENABLED[key]) {
      console.log(`- ${src.name}: skipped (disabled)`);
      continue;
    }
    const parser = PARSERS[src.parser];
    let raw;
    try {
      raw = parser(src.file);
    } catch (e) {
      console.error(`! ${src.name}: could not read ${src.file} — ${e.message}`);
      console.error(`  ${src.download_note}`);
      continue;
    }
    summary.byparse[src.name] = raw.length;
    console.log(`> ${src.name}: parsed ${raw.length} rows`);

    for (const r of raw) {
      const row = {
        activity: r.activity,
        category: r.category ?? null,
        scope: r.scope ?? null,
        scope3_category: r.scope3_category ?? null,
        factor: r.factor,
        unit: r.unit,
        gas: r.gas ?? "CO2e",
        gwp_version: r.gwp_version ?? null,
        region: r.region ?? "GLOBAL",
        egrid_subregion: r.egrid_subregion ?? null,
        published_year: src.year,
        source: src.name,
        source_version: src.version,
        source_url: src.source_url,
        license: src.license,
      };
      row.dedup_hash = makeDedupHash(row);

      try {
        const res = await pool.query(UPSERT, [
          row.activity, row.category, row.scope, row.scope3_category, row.factor,
          row.unit, row.gas, row.gwp_version, row.region, row.egrid_subregion,
          row.published_year, row.source, row.source_version, row.source_url,
          row.license, row.dedup_hash,
        ]);
        if (res.rowCount === 1) summary.inserted++;
        else summary.skipped++; // conflict but older year -> not overwritten
      } catch (e) {
        summary.skipped++;
        if (process.env.DEBUG) console.error("row error:", e.message, row.activity);
      }
    }
  }

  console.log("\n=== INGESTION COMPLETE ===");
  console.log("Parsed per source:", summary.byparse);
  console.log(`Inserted/updated: ${summary.inserted}`);
  console.log(`Skipped (dup or older): ${summary.skipped}`);
  await pool.end();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});

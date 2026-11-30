import pg from "pg";
import { makeDedupHash } from "./dedup.js";

// Adds + populates a dedup_hash on your EXISTING factor table so new ingests
// can dedup against your 2,300 rows. Point TABLE / column names at your real
// schema (ask Replit to confirm the column names if unsure).

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

const TABLE = process.env.EXISTING_TABLE || "emission_factors";
// Map your existing columns -> the fields the hash needs.
// Change the right-hand strings to match your real column names.
const COLS = {
  activity: "activity",
  unit: "unit",
  region: "region",
  scope: "scope",
  scope3_category: "scope3_category",
  gas: "gas",
  source: "source",
};

async function run() {
  await pool.query(`ALTER TABLE ${TABLE} ADD COLUMN IF NOT EXISTS dedup_hash TEXT;`);

  const { rows } = await pool.query(`SELECT * FROM ${TABLE} WHERE dedup_hash IS NULL;`);
  console.log(`Backfilling ${rows.length} rows in ${TABLE}...`);

  let n = 0;
  for (const r of rows) {
    const hash = makeDedupHash({
      activity: r[COLS.activity],
      unit: r[COLS.unit],
      region: r[COLS.region],
      scope: r[COLS.scope],
      scope3_category: r[COLS.scope3_category],
      gas: r[COLS.gas],
      source: r[COLS.source] || "HEADWATERS", // default family for your originals
    });
    await pool.query(`UPDATE ${TABLE} SET dedup_hash = $1 WHERE id = $2`, [hash, r.id]);
    n++;
  }

  // Once populated, enforce uniqueness so the upsert can target it.
  await pool.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLE}_dedup ON ${TABLE}(dedup_hash);`
  ).catch((e) => console.warn("Could not create unique index (dupes exist?):", e.message));

  console.log(`Done. Backfilled ${n} rows.`);
  await pool.end();
}

run().catch((e) => { console.error(e); process.exit(1); });

import { SOURCES, ENABLED } from "./sources/registry.js";
import { PARSERS } from "./sources/parsers.js";
import fs from "fs";

// ============================================================
// DRY RUN — run this BEFORE ingest.js.
//   node validate.js
// It parses every enabled source file and reports row counts + a sample,
// WITHOUT touching the database. If a file's columns moved, you get a clear
// error here instead of a silent empty load. Fix, re-run, then ingest.
// ============================================================

let allGood = true;

for (const [key, src] of Object.entries(SOURCES)) {
  if (!ENABLED[key]) {
    console.log(`- ${src.name}: disabled, skipping`);
    continue;
  }
  if (!fs.existsSync(src.file)) {
    console.log(`✗ ${src.name}: file not found at ${src.file}`);
    console.log(`    -> ${src.download_note}`);
    allGood = false;
    continue;
  }
  try {
    const rows = PARSERS[src.parser](src.file);
    if (!rows.length) {
      console.log(`✗ ${src.name}: parsed 0 rows (columns may have moved).`);
      allGood = false;
      continue;
    }
    const sample = rows[0];
    console.log(`✓ ${src.name}: ${rows.length} rows`);
    console.log(`    sample: "${sample.activity}" = ${sample.factor} ${sample.unit} (scope ${sample.scope ?? "?"})`);
  } catch (e) {
    console.log(`✗ ${src.name}: ${e.message}`);
    allGood = false;
  }
}

console.log(
  allGood
    ? "\nAll enabled sources parsed cleanly. Safe to run: node ingest.js"
    : "\nFix the issues above, then re-run validate.js before ingesting."
);
process.exit(allGood ? 0 : 1);

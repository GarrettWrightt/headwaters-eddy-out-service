/**
 * scripts/ingest-factors.ts
 * Run with: npx tsx scripts/ingest-factors.ts
 *
 * Parses 4 source files, deduplicates against the existing emission_factors table,
 * inserts new factors and updates outdated ones, then prints the final total.
 *
 * Sources:
 *   - Ember Yearly Electricity Data CSV   (CC-BY 4.0)
 *   - EPA eGRID2023 xlsx                  (Public Domain)
 *   - DEFRA 2025 GHG Conversion Factors   (OGL-v3.0)
 *   - EPA GHG Emission Factors Hub 2025   (Public Domain)
 */

import XLSX from "xlsx";
import { readFileSync } from "fs";
import pg from "pg";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// ─── Types ────────────────────────────────────────────────────────────────────

interface Factor {
  category: string;
  subcategory: string | null;
  scope: number;
  scopeCategory: string | null;
  activityType: string;
  unit: string;
  co2Factor: number;
  ch4Factor: number;
  n2oFactor: number;
  co2eFactor: number;
  region: string;
  country: string | null;
  source: string;
  sourceYear: string;
  methodology: string | null;
  isMarketBased: boolean;
  isLocationBased: boolean;
  gwpSource: string;
  notes: string | null;
}

function dedupKey(f: Factor): string {
  return [f.activityType, f.unit, f.region, f.source]
    .map((s) => (s ?? "").toLowerCase().trim().replace(/\s+/g, " "))
    .join("|");
}

// ─── CSV helpers ──────────────────────────────────────────────────────────────

/** Very small RFC-4180 parser — handles quoted commas correctly. */
function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') { inQuote = false; }
      else { cur += ch; }
    } else {
      if (ch === '"') { inQuote = true; }
      else if (ch === ',') { out.push(cur); cur = ""; }
      else { cur += ch; }
    }
  }
  out.push(cur);
  return out;
}

// ─── EMBER ────────────────────────────────────────────────────────────────────

function parseEmber(file: string): Factor[] {
  console.log("  Parsing Ember CSV…");
  const raw = readFileSync(file, "utf-8");
  const lines = raw.split("\n");
  const header = parseCsvLine(lines[0]);

  const areaIdx = header.indexOf("Area");
  const isoIdx  = header.indexOf("ISO 3 code");
  const yearIdx = header.indexOf("Year");
  const catIdx  = header.indexOf("Category");
  const varIdx  = header.indexOf("Variable");
  const unitIdx = header.indexOf("Unit");
  const valIdx  = header.indexOf("Value");

  if ([areaIdx, isoIdx, yearIdx, catIdx, varIdx, unitIdx, valIdx].includes(-1)) {
    console.error("  Ember: header columns not found — skipping");
    return [];
  }

  // Collect best (most recent) CO2 intensity per ISO-3 country code
  const best = new Map<string, { year: number; value: number; area: string }>();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = parseCsvLine(line);
    if (cols[catIdx] !== "Power sector emissions") continue;
    if (cols[varIdx] !== "CO2 intensity")           continue;
    if (cols[unitIdx] !== "gCO2/kWh")               continue;

    const iso  = cols[isoIdx]?.trim();
    if (!iso || iso.length !== 3)                   continue;
    const year  = parseInt(cols[yearIdx]);
    const value = parseFloat(cols[valIdx]);
    if (!isFinite(value) || value <= 0)             continue;

    const prev = best.get(iso);
    if (!prev || year > prev.year) {
      best.set(iso, { year, value, area: cols[areaIdx]?.trim() });
    }
  }

  const factors: Factor[] = [];
  for (const [iso, { year, value, area }] of best) {
    const kgPerKwh = parseFloat((value / 1000).toFixed(6));
    factors.push({
      category: "Electricity",
      subcategory: "Grid Electricity",
      scope: 2,
      scopeCategory: "purchased_electricity",
      activityType: `Grid Electricity — ${area} (${iso})`,
      unit: "kgCO2e/kWh",
      co2Factor: kgPerKwh,
      ch4Factor: 0,
      n2oFactor: 0,
      co2eFactor: kgPerKwh,
      region: iso,
      country: iso,
      source: "Ember",
      sourceYear: String(year),
      methodology: "Ember Yearly Electricity Data — CO2 intensity gCO2/kWh",
      isMarketBased: false,
      isLocationBased: true,
      gwpSource: "AR5",
      notes: "CC-BY 4.0 — Ember Energy. https://ember-energy.org/data/",
    });
  }
  console.log(`  Ember: ${factors.length} country electricity factors`);
  return factors;
}

// ─── eGRID ────────────────────────────────────────────────────────────────────

function parseEgrid(file: string): Factor[] {
  console.log("  Parsing eGRID xlsx…");
  const wb  = XLSX.readFile(file);
  const mat = XLSX.utils.sheet_to_json(wb.Sheets["SRL23"], { header: 1, defval: null }) as any[][];

  // Row 0 = long names, Row 1 = short codes
  const codes = (mat[1] as string[]).map((c) => String(c ?? "").trim());
  const idx   = (s: string) => codes.indexOf(s);

  const subrgnIdx  = idx("SUBRGN");
  const srnameIdx  = idx("SRNAME");
  const src2ertaIdx= idx("SRC2ERTA");  // lb CO2e/MWh — output emission rate (CO2-equivalent)
  const srco2rtaIdx= idx("SRCO2RTA");  // lb CO2/MWh
  const srch4rtaIdx= idx("SRCH4RTA");  // lb CH4/MWh
  const srn2ortaIdx= idx("SRN2ORTA");  // lb N2O/MWh

  const factors: Factor[] = [];
  for (let i = 2; i < mat.length; i++) {
    const row = mat[i];
    if (!row) continue;
    const subrgn = String(row[subrgnIdx] ?? "").trim().toUpperCase();
    if (!subrgn || subrgn.length < 2 || subrgn.length > 6) continue;
    const srname = String(row[srnameIdx] ?? "").trim();

    let co2eRate = parseFloat(row[src2ertaIdx]);
    const co2Rate = parseFloat(row[srco2rtaIdx]);
    const ch4Rate = parseFloat(row[srch4rtaIdx]);
    const n2oRate = parseFloat(row[srn2ortaIdx]);

    if (!isFinite(co2eRate)) {
      if (isFinite(co2Rate)) co2eRate = co2Rate + (isFinite(ch4Rate) ? ch4Rate * 28 : 0) + (isFinite(n2oRate) ? n2oRate * 265 : 0);
      else continue;
    }

    const LB_TO_KG_PER_KWH = 0.453592 / 1000; // lb/MWh → kgCO2e/kWh
    factors.push({
      category: "Electricity",
      subcategory: "US Grid Electricity (eGRID subregion)",
      scope: 2,
      scopeCategory: "purchased_electricity",
      activityType: `Grid Electricity — ${srname} (${subrgn})`,
      unit: "kgCO2e/kWh",
      co2Factor: parseFloat((co2Rate  * LB_TO_KG_PER_KWH).toFixed(6)),
      ch4Factor: parseFloat((ch4Rate  * LB_TO_KG_PER_KWH).toFixed(6)),
      n2oFactor: parseFloat((n2oRate  * LB_TO_KG_PER_KWH).toFixed(6)),
      co2eFactor: parseFloat((co2eRate * LB_TO_KG_PER_KWH).toFixed(6)),
      region: `US-${subrgn}`,
      country: "US",
      source: "eGRID",
      sourceYear: "2023",
      methodology: `EPA eGRID2023 — subregion output emission rate (SRC2ERTA) — ${subrgn}`,
      isMarketBased: false,
      isLocationBased: true,
      gwpSource: "AR5",
      notes: "Public Domain — US EPA. https://www.epa.gov/egrid. eGRID2023 rev2.",
    });
  }
  console.log(`  eGRID: ${factors.length} subregion factors`);
  return factors;
}

// ─── DEFRA ────────────────────────────────────────────────────────────────────

const DEFRA_SHEETS: Record<string, { scope: number; cat: string; sub: string; scopeCat: string; region: string; country: string | null }> = {
  "Fuels":                      { scope: 1, cat: "Stationary Combustion", sub: "Fuels",            scopeCat: "stationary_combustion", region: "United Kingdom", country: "GB" },
  "Bioenergy":                  { scope: 1, cat: "Stationary Combustion", sub: "Bioenergy",         scopeCat: "stationary_combustion", region: "United Kingdom", country: "GB" },
  "Refrigerant & other":        { scope: 1, cat: "Fugitive Emissions",    sub: "Refrigerants",      scopeCat: "fugitive_emissions",    region: "Global",         country: null },
  "Passenger vehicles":         { scope: 1, cat: "Mobile Combustion",     sub: "Passenger Vehicles",scopeCat: "mobile_combustion",     region: "United Kingdom", country: "GB" },
  "Delivery vehicles":          { scope: 1, cat: "Mobile Combustion",     sub: "Delivery Vehicles", scopeCat: "mobile_combustion",     region: "United Kingdom", country: "GB" },
  "UK electricity":             { scope: 2, cat: "Electricity",           sub: "UK Grid",           scopeCat: "purchased_electricity", region: "United Kingdom", country: "GB" },
  "Heat and steam":             { scope: 2, cat: "Electricity",           sub: "Heat and Steam",    scopeCat: "purchased_electricity", region: "United Kingdom", country: "GB" },
  "Overseas electricity":       { scope: 2, cat: "Electricity",           sub: "Overseas Grid",     scopeCat: "purchased_electricity", region: "Global",         country: null },
  "Transmission and distribution": { scope: 3, cat: "Fuel & Energy",     sub: "T&D Losses",        scopeCat: "cat3_fuel_energy",      region: "United Kingdom", country: "GB" },
  "WTT- fuels":                 { scope: 3, cat: "Fuel & Energy",        sub: "WTT Fuels",          scopeCat: "cat3_fuel_energy",      region: "United Kingdom", country: "GB" },
  "WTT- bioenergy":             { scope: 3, cat: "Fuel & Energy",        sub: "WTT Bioenergy",      scopeCat: "cat3_fuel_energy",      region: "United Kingdom", country: "GB" },
};

function parseDefraSheet(
  mat: any[][],
  cfg: (typeof DEFRA_SHEETS)[string],
  sheetName: string
): Factor[] {
  // Find header row: has a column whose lower-cased text is exactly "unit"
  let headerIdx = -1;
  let co2eCol   = -1;
  let co2Col    = -1;
  let ch4Col    = -1;
  let n2oCol    = -1;
  let fuelCol   = 1; // default — fuel name always in col 1
  let unitCol   = 2; // default
  let catCol    = 0; // category carry-forward

  for (let i = 0; i < Math.min(mat.length, 40); i++) {
    const row = mat[i];
    if (!row) continue;
    const r = row.map((c: any) => String(c ?? "").toLowerCase().trim());
    // Header row has "unit" in position 2 and "kg co2e" nearby
    if ((r[2] === "unit" || r[1] === "unit") && r.some((c: string) => c.includes("kg co2e"))) {
      headerIdx = i;
      // Identify exact columns
      for (let c = 0; c < r.length; c++) {
        const cell = r[c];
        if (cell === "unit")                         unitCol = c;
        if (c > 0 && cell === "kg co2e")             co2eCol = c;
        if (cell.includes("co2 per unit") && !cell.includes("ch4") && !cell.includes("n2o")) co2Col = c;
        if (cell.includes("ch4 per unit"))           ch4Col  = c;
        if (cell.includes("n2o per unit"))           n2oCol  = c;
      }
      fuelCol = unitCol - 1; // fuel is always one column left of unit
      catCol  = fuelCol - 1; // category is always one column left of fuel
      if (catCol < 0) catCol = 0;
      break;
    }
  }
  if (headerIdx === -1 || co2eCol === -1) return [];

  const factors: Factor[] = [];
  let lastCat = "";

  for (let i = headerIdx + 1; i < mat.length; i++) {
    const row = mat[i];
    if (!row) continue;

    const rawCat  = row[catCol];
    const rawFuel = row[fuelCol];
    const rawUnit = row[unitCol];
    const rawCo2e = row[co2eCol];
    const rawCo2  = co2Col  >= 0 ? row[co2Col]  : null;
    const rawCh4  = ch4Col  >= 0 ? row[ch4Col]  : null;
    const rawN2o  = n2oCol  >= 0 ? row[n2oCol]  : null;

    // Carry-forward category
    if (rawCat != null && typeof rawCat === "string" && rawCat.trim() && isNaN(parseFloat(rawCat.trim()))) {
      lastCat = rawCat.trim();
    }

    const fuel   = rawFuel != null && String(rawFuel).trim() ? String(rawFuel).trim() : null;
    if (!fuel) continue;
    // Skip rows that look like sub-headers (no numeric CO2e)
    const co2e = parseFloat(rawCo2e);
    if (!isFinite(co2e)) continue;

    const unit = rawUnit != null && String(rawUnit).trim() ? String(rawUnit).trim() : "unit";
    const co2  = parseFloat(rawCo2 ?? NaN);
    const ch4  = parseFloat(rawCh4 ?? NaN);
    const n2o  = parseFloat(rawN2o ?? NaN);

    const activityType = lastCat ? `${lastCat} — ${fuel}` : fuel;

    // Overseas electricity: fuel col contains country name → override region
    let region  = cfg.region;
    let country = cfg.country;
    if (sheetName === "Overseas electricity") {
      region  = fuel;
      country = null;
    }

    factors.push({
      category: cfg.cat,
      subcategory: lastCat || cfg.sub,
      scope: cfg.scope,
      scopeCategory: cfg.scopeCat,
      activityType,
      unit,
      co2Factor:  parseFloat((isFinite(co2) ? co2  : co2e).toFixed(6)),
      ch4Factor:  parseFloat((isFinite(ch4) ? ch4  : 0   ).toFixed(6)),
      n2oFactor:  parseFloat((isFinite(n2o) ? n2o  : 0   ).toFixed(6)),
      co2eFactor: parseFloat(co2e.toFixed(6)),
      region,
      country,
      source: "DEFRA",
      sourceYear: "2025",
      methodology: `DEFRA 2025 GHG Conversion Factors — ${sheetName}`,
      isMarketBased: false,
      isLocationBased: true,
      gwpSource: "AR5",
      notes: "OGL-v3.0 — UK Government. https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2025",
    });
  }
  return factors;
}

function parseDefra(file: string): Factor[] {
  console.log("  Parsing DEFRA xlsx…");
  const wb = XLSX.readFile(file);
  const all: Factor[] = [];

  for (const [sheetName, cfg] of Object.entries(DEFRA_SHEETS)) {
    if (!wb.Sheets[sheetName]) { console.log(`    [skip] sheet "${sheetName}" not found`); continue; }
    const mat  = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null }) as any[][];
    const rows = parseDefraSheet(mat, cfg, sheetName);
    if (rows.length) console.log(`    ${sheetName}: ${rows.length} factors`);
    else             console.log(`    [warn] ${sheetName}: 0 factors parsed`);
    all.push(...rows);
  }
  console.log(`  DEFRA total: ${all.length} factors`);
  return all;
}

// ─── EPA ──────────────────────────────────────────────────────────────────────

function parseEpa(file: string): Factor[] {
  console.log("  Parsing EPA xlsx…");
  const wb  = XLSX.readFile(file);
  const mat = XLSX.utils.sheet_to_json(wb.Sheets["Emission Factors Hub"], { header: 1, defval: null }) as any[][];

  const factors: Factor[] = [];
  let currentTableName = "Stationary Combustion";
  let currentCategory  = "";
  let headerIdx        = -1;
  let fuelCol          = -1;
  let co2Col           = -1;
  let ch4Col           = -1;
  let n2oCol           = -1;
  let unitLabel        = "kgCO2e/mmBtu"; // default; updated per table

  // GWP AR5
  const CH4_GWP = 28;
  const N2O_GWP = 265;

  for (let i = 0; i < mat.length; i++) {
    const row = mat[i];
    if (!row) continue;
    const cells = row.map((c: any) => String(c ?? "").trim());
    const joined = cells.filter(Boolean).join(" ");

    // Table header detection (e.g. "Table 1    Stationary Combustion")
    if (/^\s*Table\s+\d+/i.test(joined)) {
      const m = joined.match(/Table\s+\d+\s+(.+)/i);
      if (m) currentTableName = m[1].trim().replace(/\s+/g, " ");
      headerIdx = -1; fuelCol = -1; co2Col = -1; ch4Col = -1; n2oCol = -1;
      currentCategory = "";
      continue;
    }

    // Header row detection: has "Fuel Type" cell
    if (cells.some((c) => /^fuel type$/i.test(c))) {
      headerIdx = i;
      fuelCol   = cells.findIndex((c) => /^fuel type$/i.test(c));
      // Units clarification is on the NEXT row
      const unitRow = (mat[i + 1] ?? []).map((c: any) => String(c ?? "").trim());
      // CO2 factor column: kg CO2 per mmBtu
      co2Col = unitRow.findIndex((c) => /kg\s*co2\s*per\s*mm ?btu/i.test(c));
      ch4Col = unitRow.findIndex((c) => /g\s*ch4\s*per\s*mm ?btu/i.test(c));
      n2oCol = unitRow.findIndex((c) => /g\s*n2o\s*per\s*mm ?btu/i.test(c));
      unitLabel = "kgCO2e/mmBtu";
      continue;
    }

    if (headerIdx === -1 || fuelCol < 0 || co2Col < 0) continue;

    // Category sub-header (no fuel name in fuelCol but has text)
    if (!cells[fuelCol] && cells.some(Boolean)) {
      const txt = cells.find(Boolean);
      if (txt && isNaN(parseFloat(txt))) { currentCategory = txt; continue; }
    }

    const fuelName = cells[fuelCol];
    if (!fuelName || !isNaN(parseFloat(fuelName))) continue; // skip numeric rows

    const co2  = parseFloat(row[co2Col]); // kg CO2/mmBtu
    if (!isFinite(co2) || co2 <= 0)  continue;
    const ch4G = parseFloat(row[ch4Col] ?? NaN); // g CH4/mmBtu
    const n2oG = parseFloat(row[n2oCol] ?? NaN); // g N2O/mmBtu
    const ch4  = isFinite(ch4G) ? ch4G / 1000 : 0; // g → kg
    const n2o  = isFinite(n2oG) ? n2oG / 1000 : 0;
    const co2e = co2 + ch4 * CH4_GWP + n2o * N2O_GWP;

    const actType = currentCategory ? `${currentCategory} — ${fuelName}` : fuelName;

    let scope = 1, cat = "Stationary Combustion", scopeCat = "stationary_combustion";
    if (/mobile/i.test(currentTableName))     { scope = 1; cat = "Mobile Combustion"; scopeCat = "mobile_combustion"; }
    if (/electricity/i.test(currentTableName)){ scope = 2; cat = "Electricity";        scopeCat = "purchased_electricity"; }
    if (/business travel/i.test(currentTableName))  { scope = 3; cat = "Business Travel"; scopeCat = "cat6_business_travel"; }
    if (/freight/i.test(currentTableName))    { scope = 3; cat = "Freight Transport";  scopeCat = "cat4_upstream_transport"; }
    if (/waste/i.test(currentTableName))      { scope = 3; cat = "Waste";             scopeCat = "cat5_waste"; }
    if (/supply chain|purchased goods/i.test(currentTableName)) { scope = 3; cat = "Supply Chain"; scopeCat = "cat1_purchased_goods"; }

    factors.push({
      category: cat,
      subcategory: currentCategory || "Fuels",
      scope,
      scopeCategory: scopeCat,
      activityType: actType,
      unit: unitLabel,
      co2Factor:  parseFloat(co2.toFixed(6)),
      ch4Factor:  parseFloat(ch4.toFixed(6)),
      n2oFactor:  parseFloat(n2o.toFixed(6)),
      co2eFactor: parseFloat(co2e.toFixed(6)),
      region: "United States",
      country: "US",
      source: "EPA",
      sourceYear: "2025",
      methodology: `EPA GHG Emission Factors Hub 2025 — ${currentTableName}`,
      isMarketBased: false,
      isLocationBased: true,
      gwpSource: "AR5",
      notes: "Public Domain — US EPA. https://www.epa.gov/climateleadership/ghg-emission-factors-hub",
    });
  }
  console.log(`  EPA: ${factors.length} factors`);
  return factors;
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function main() {
  console.log("=== Headwaters Emission Factor Ingestion ===\n");

  // 1. Load existing factor keys for dedup
  const { rows: existing } = await pool.query<{
    id: string; activity_type: string; unit: string; region: string; source: string; source_year: string | null;
  }>(`SELECT id, activity_type, unit, region, source, source_year
      FROM emission_factors
      WHERE is_custom IS NOT TRUE OR is_custom IS NULL`);

  const existingMap = new Map<string, { id: string; sourceYear: number }>();
  for (const r of existing) {
    const key = [r.activity_type, r.unit, r.region, r.source]
      .map((s) => (s ?? "").toLowerCase().trim().replace(/\s+/g, " "))
      .join("|");
    existingMap.set(key, { id: r.id, sourceYear: parseInt(r.source_year ?? "0") || 0 });
  }
  console.log(`Loaded ${existing.length} existing system factors.\n`);

  // 2. Parse all sources
  const allFactors: Factor[] = [];

  const sources = [
    { name: "Ember",  parse: () => parseEmber("attached_assets/yearly_full_release_long_format_1780091757456.csv") },
    { name: "eGRID",  parse: () => parseEgrid("attached_assets/egrid2023_data_rev2_1780091757459.xlsx") },
    { name: "DEFRA",  parse: () => parseDefra("attached_assets/ghg-conversion-factors-2025-full-set_1780091757460.xlsx") },
    { name: "EPA",    parse: () => parseEpa("attached_assets/ghg-emission-factors-hub-2025_1780091757460.xlsx") },
  ];

  for (const src of sources) {
    try { allFactors.push(...src.parse()); }
    catch (e: any) { console.error(`ERROR parsing ${src.name}: ${e.message}\n${e.stack}`); }
  }
  console.log(`\nParsed ${allFactors.length} candidate factors from all sources.`);

  // 3. Self-dedup (within new batch): keep last-seen per key
  const dedupedNew = new Map<string, Factor>();
  for (const f of allFactors) dedupedNew.set(dedupKey(f), f);
  console.log(`After self-dedup: ${dedupedNew.size} unique new factors.`);

  // 4. Upsert against DB
  let inserted = 0, updated = 0, skipped = 0;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const [key, f] of dedupedNew) {
      const existing = existingMap.get(key);
      if (!existing) {
        // New factor — insert
        await client.query(
          `INSERT INTO emission_factors
             (id, category, subcategory, scope, scope_category, activity_type, unit,
              co2_factor, ch4_factor, n2o_factor, co2e_factor, region, country,
              source, source_year, methodology, is_market_based, is_location_based,
              gwp_source, notes, is_custom)
           VALUES
             (gen_random_uuid(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19, FALSE)`,
          [f.category, f.subcategory, f.scope, f.scopeCategory, f.activityType, f.unit,
           f.co2Factor, f.ch4Factor, f.n2oFactor, f.co2eFactor, f.region, f.country,
           f.source, f.sourceYear, f.methodology, f.isMarketBased, f.isLocationBased,
           f.gwpSource, f.notes]
        );
        inserted++;
      } else if (parseInt(f.sourceYear) > existing.sourceYear) {
        // Newer year — update factor values
        await client.query(
          `UPDATE emission_factors SET
             co2_factor=$1, ch4_factor=$2, n2o_factor=$3, co2e_factor=$4,
             source_year=$5, methodology=$6, notes=$7
           WHERE id=$8`,
          [f.co2Factor, f.ch4Factor, f.n2oFactor, f.co2eFactor,
           f.sourceYear, f.methodology, f.notes, existing.id]
        );
        updated++;
      } else {
        skipped++;
      }
    }
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }

  // 5. Final count
  const { rows: countRows } = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM emission_factors WHERE is_custom IS NOT TRUE OR is_custom IS NULL`
  );
  const finalCount: number = countRows[0].cnt;

  console.log("\n=== INGESTION COMPLETE ===");
  console.log(`  Inserted : ${inserted}`);
  console.log(`  Updated  : ${updated} (newer source year replaced older)`);
  console.log(`  Skipped  : ${skipped} (already up-to-date or same year)`);
  console.log(`\n  FINAL TOTAL: ${finalCount} system emission factors`);

  await pool.end();
  return finalCount;
}

main().catch((e) => { console.error(e); process.exit(1); });

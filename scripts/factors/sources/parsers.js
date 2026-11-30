import XLSX from "xlsx";
import fs from "fs";
import { parse as parseCsv } from "csv-parse/sync";
import { SUBREGION_NAMES } from "./egrid-state-map.js";

// ============================================================
// Self-correcting parsers.
//
// Instead of relying on exact column names (which DEFRA & EPA change every
// year), each parser finds the right column by matching a list of regex
// patterns against the header row. If it can't find a required column, it
// throws a clear error telling you exactly which file/sheet to look at and
// what headers it actually saw -- so you fix it in seconds instead of getting
// silent zero-row output.
//
// Every parser returns rows in this shape (provenance added later by ingest.js):
// { activity, category, scope, scope3_category?, factor, unit, gas?,
//   gwp_version?, region?, egrid_subregion? }
// ============================================================

// --- find the index of the first header cell matching ANY of the patterns ---
function findCol(header, patterns) {
  for (let i = 0; i < header.length; i++) {
    const h = String(header[i] ?? "").trim();
    if (!h) continue;
    if (patterns.some((p) => p.test(h))) return i;
  }
  return -1;
}

// --- find which row in a matrix is the header row (most pattern matches) ---
function findHeaderRow(matrix, mustMatch) {
  let best = { idx: -1, score: 0 };
  for (let i = 0; i < Math.min(matrix.length, 30); i++) {
    const row = matrix[i];
    if (!Array.isArray(row)) continue;
    const score = mustMatch.reduce(
      (acc, pats) => acc + (findCol(row.map(String), pats) >= 0 ? 1 : 0),
      0
    );
    if (score > best.score) best = { idx: i, score };
  }
  return best.idx;
}

function toNum(v) {
  if (v == null) return NaN;
  return Number(String(v).replace(/,/g, "").trim());
}

function inferScope(text = "", activity = "") {
  const t = (text + " " + activity).toLowerCase();
  if (/electricity|grid|egrid|t&d|transmission/.test(t)) return 2;
  if (/wtt|well[- ]to[- ]tank|business travel|hotel|freight|waste|water|commuting|purchased goods|upstream|downstream/.test(t)) return 3;
  if (/fuel|combustion|refrigerant|fugitive|company vehicle|stationary|mobile/.test(t)) return 1;
  return null;
}

// Pattern banks reused across parsers
const P = {
  activity: [/^activity$/i, /level ?3/i, /level ?2/i, /fuel type/i, /^fuel$/i, /vehicle type/i, /^material$/i, /description/i, /^activity/i],
  unit: [/^unit$/i, /^units$/i, /^uom$/i, /per unit/i],
  factor: [/conversion factor/i, /kg ?co2e/i, /co2e per/i, /total.*co2e/i, /emission factor/i, /^ef value$/i, /^value$/i, /co2 factor/i, /kg ?co2\b/i, /co2 per unit/i, /lb ?co2/i],
};

// =================== DEFRA ===================
export function parseDefra(file) {
  const wb = XLSX.readFile(file);
  const rows = [];
  let parsedAnySheet = false;

  for (const sheetName of wb.SheetNames) {
    if (/cover|intro|contents|notes|index|glossary/i.test(sheetName)) continue;
    const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null });
    const hIdx = findHeaderRow(matrix, [P.activity, P.unit, P.factor]);
    if (hIdx === -1) continue;
    const header = matrix[hIdx].map((c) => String(c ?? "").trim());

    const aCol = findCol(header, P.activity);
    const uCol = findCol(header, P.unit);
    const fCol = findCol(header, P.factor);
    if (aCol === -1 || fCol === -1) continue; // this sheet isn't a factor table

    parsedAnySheet = true;
    for (let i = hIdx + 1; i < matrix.length; i++) {
      const row = matrix[i];
      if (!row) continue;
      const activity = row[aCol];
      const factor = toNum(row[fCol]);
      if (!activity || !isFinite(factor)) continue;
      rows.push({
        activity: String(activity).trim(),
        category: sheetName,
        scope: inferScope(sheetName, String(activity)),
        factor,
        unit: uCol >= 0 && row[uCol] ? String(row[uCol]).trim() : "unit",
        gas: "CO2e",
        gwp_version: "AR5",
        region: "GB",
      });
    }
  }

  if (!parsedAnySheet) {
    throw new Error(
      `DEFRA: no factor table found in ${file}. Sheets seen: ${wb.SheetNames.join(", ")}. ` +
      `Open the file and check that a sheet has Activity + Unit + a "...Conversion Factor..." column.`
    );
  }
  return rows;
}

// =================== EPA Hub ===================
export function parseEpaHub(file) {
  const wb = XLSX.readFile(file);
  const rows = [];
  let parsedAnySheet = false;

  for (const sheetName of wb.SheetNames) {
    if (/cover|intro|contents|notes|toc|change|glossary/i.test(sheetName)) continue;
    const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null });
    const hIdx = findHeaderRow(matrix, [P.activity, P.factor]);
    if (hIdx === -1) continue;
    const header = matrix[hIdx].map((c) => String(c ?? "").trim());

    const aCol = findCol(header, P.activity);
    const uCol = findCol(header, P.unit);
    const fCol = findCol(header, P.factor);
    if (aCol === -1 || fCol === -1) continue;

    parsedAnySheet = true;
    for (let i = hIdx + 1; i < matrix.length; i++) {
      const row = matrix[i];
      if (!row) continue;
      const activity = row[aCol];
      const factor = toNum(row[fCol]);
      if (!activity || !isFinite(factor)) continue;
      rows.push({
        activity: String(activity).trim(),
        category: sheetName,
        scope: inferScope(sheetName, String(activity)),
        factor,
        unit: uCol >= 0 && row[uCol] ? String(row[uCol]).trim() : "unit",
        gas: "CO2e",
        gwp_version: "AR5",
        region: "US",
      });
    }
  }

  if (!parsedAnySheet) {
    throw new Error(
      `EPA: no factor table found in ${file}. Sheets seen: ${wb.SheetNames.join(", ")}. ` +
      `Open the file and check a sheet has an activity/fuel column + a CO2e/emission-factor column.`
    );
  }
  return rows;
}

// =================== eGRID ===================
export function parseEgrid(file) {
  const wb = XLSX.readFile(file);
  const rows = [];
  const candidateSheets = wb.SheetNames.filter((s) => /SRL|subregion|output|rate/i.test(s));
  const sheetsToTry = candidateSheets.length ? candidateSheets : wb.SheetNames;

  for (const sheetName of sheetsToTry) {
    const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null });
    const acrPats = [/acronym/i];
    const co2ePats = [/co2e.*lb\/mwh/i, /total output.*co2e/i, /co2e output/i, /co2e.*rate/i];
    const hIdx = findHeaderRow(matrix, [acrPats, co2ePats]);
    if (hIdx === -1) continue;
    const header = matrix[hIdx].map((c) => String(c ?? "").trim());
    const acrCol = findCol(header, acrPats);
    const co2eCol = findCol(header, co2ePats);
    if (acrCol === -1 || co2eCol === -1) continue;

    for (let i = hIdx + 1; i < matrix.length; i++) {
      const row = matrix[i];
      if (!row) continue;
      const acr = String(row[acrCol] ?? "").trim().toUpperCase();
      if (!SUBREGION_NAMES[acr]) continue;
      const lbPerMwh = toNum(row[co2eCol]);
      if (!isFinite(lbPerMwh)) continue;
      const kgPerKwh = (lbPerMwh * 0.453592) / 1000; // lb/MWh -> kgCO2e/kWh
      rows.push({
        activity: `Grid electricity — ${SUBREGION_NAMES[acr]} (${acr})`,
        category: "Electricity (eGRID subregion)",
        scope: 2,
        factor: Number(kgPerKwh.toFixed(6)),
        unit: "kgCO2e/kWh",
        gas: "CO2e",
        gwp_version: "AR5",
        region: acr,
        egrid_subregion: acr,
      });
    }
    if (rows.length) break;
  }

  if (!rows.length) {
    throw new Error(
      `eGRID: no subregion rate table found in ${file}. Sheets seen: ${wb.SheetNames.join(", ")}. ` +
      `Look for the sheet with "eGRID subregion acronym" + a CO2e lb/MWh output-rate column.`
    );
  }
  return rows;
}

// =================== Ember ===================
export function parseEmber(file) {
  const text = fs.readFileSync(file, "utf8");
  const records = parseCsv(text, { columns: true, skip_empty_lines: true });
  if (!records.length) throw new Error(`Ember: ${file} parsed to 0 rows. Check the CSV.`);

  const keys = Object.keys(records[0]);
  const intensityKey = keys.find((k) => /intensity.*gco2|gco2.*kwh|co2 intensity/i.test(k)) ||
                       keys.find((k) => /^value$/i.test(k));
  const countryKey = keys.find((k) => /country.?code|^entity$|^country$/i.test(k));
  if (!intensityKey || !countryKey) {
    throw new Error(
      `Ember: couldn't find intensity/country columns in ${file}. Columns seen: ${keys.join(", ")}.`
    );
  }

  const rows = [];
  for (const r of records) {
    const g = Number(r[intensityKey]);
    const country = r[countryKey];
    if (!isFinite(g) || g <= 0 || !country) continue;
    rows.push({
      activity: `Grid electricity — ${country}`,
      category: "Electricity (national grid)",
      scope: 2,
      factor: Number((g / 1000).toFixed(6)), // gCO2/kWh -> kgCO2e/kWh
      unit: "kgCO2e/kWh",
      gas: "CO2e",
      region: String(country).trim(),
    });
  }
  return rows;
}

// =================== IPCC EFDB ===================
export function parseIpcc(file) {
  const text = fs.readFileSync(file, "utf8");
  const records = parseCsv(text, { columns: true, skip_empty_lines: true });
  if (!records.length) throw new Error(`IPCC: ${file} parsed to 0 rows.`);

  const keys = Object.keys(records[0]);
  const actKey = keys.find((k) => /description|ipcc category|^fuel$/i.test(k));
  const valKey = keys.find((k) => /^value$/i.test(k) || /ef value/i.test(k));
  const unitKey = keys.find((k) => /^unit$/i.test(k));
  if (!actKey || !valKey || !unitKey) {
    throw new Error(
      `IPCC: couldn't find description/value/unit columns in ${file}. Columns seen: ${keys.join(", ")}.`
    );
  }

  const rows = [];
  for (const r of records) {
    const n = toNum(r[valKey]);
    if (!r[actKey] || !isFinite(n) || !r[unitKey]) continue;
    rows.push({
      activity: String(r[actKey]).trim(),
      category: "IPCC EFDB",
      scope: inferScope(String(r["IPCC Category"] || ""), String(r[actKey])),
      factor: n,
      unit: String(r[unitKey]).trim(),
      gas: r["Gas"] ? String(r["Gas"]).trim() : "CO2e",
      region: r["Region"] ? String(r["Region"]).trim() : "GLOBAL",
    });
  }
  return rows;
}

export const PARSERS = { parseDefra, parseEpaHub, parseEgrid, parseEmber, parseIpcc };

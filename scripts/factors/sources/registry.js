// ============================================================
// SOURCE REGISTRY — only openly-licensed sources you can safely
// redistribute inside Headwaters. IEA is intentionally EXCLUDED
// (its data is NOT CC-licensed / not free to redistribute).
//
// Workflow: download each official file once, drop it in /data with
// the filename shown, then run `node ingest.js`. gov.uk / EPA URLs
// change per release, so a local file is the reliable path.
// ============================================================

export const SOURCES = {
  defra: {
    name: "DEFRA",
    file: "./data/defra-2025.xlsx",
    version: "2025",
    year: 2025,
    license: "OGL-v3.0", // Open Government Licence v3.0 — free commercial reuse w/ attribution
    source_url:
      "https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2025",
    download_note:
      "Download the 'condensed set (flat file)' or 'full set' xlsx from the gov.uk page above. ~4,000 factors, all 3 scopes.",
    parser: "parseDefra",
  },

  epa: {
    name: "EPA",
    file: "./data/ghg-emission-factors-hub-2025.xlsx",
    version: "2025",
    year: 2025,
    license: "Public Domain", // US federal work
    source_url:
      "https://www.epa.gov/system/files/other-files/2025-01/ghg-emission-factors-hub-2025.xlsx",
    download_note:
      "Direct xlsx link works. Stationary combustion, mobile, electricity, S3 travel/freight/waste.",
    parser: "parseEpaHub",
  },

  egrid: {
    name: "eGRID",
    file: "./data/egrid2023.xlsx",
    version: "eGRID2023",
    year: 2023, // eGRID2023 contains year-2023 data, released 09/29/2025
    license: "Public Domain",
    source_url: "https://www.epa.gov/egrid/download-data",
    download_note:
      "Download the full eGRID2023 Excel workbook. Use the 'GGL' / subregion output emission rate (SRL) sheets. 27 subregions.",
    parser: "parseEgrid",
  },

  ember: {
    name: "Ember",
    file: "./data/ember-electricity.csv",
    version: "latest",
    year: 2025,
    license: "CC-BY-4.0", // attribution required
    source_url: "https://ember-energy.org/data/",
    download_note:
      "Yearly electricity data CSV, 193 countries. Use carbon intensity (gCO2/kWh) per country-year.",
    parser: "parseEmber",
  },

  ipcc: {
    name: "IPCC",
    file: "./data/ipcc-efdb.csv",
    version: "EFDB",
    year: 2024,
    license: "Free use w/ attribution",
    source_url: "https://www.ipcc-nggip.iges.or.jp/EFDB/main.php",
    download_note:
      "Export from the IPCC Emission Factor Database. Fundamental fuel/process factors. Optional — heavy overlap with DEFRA/EPA, dedup will handle it.",
    parser: "parseIpcc",
  },
};

// Flip these to false to skip a source on a given run.
export const ENABLED = {
  defra: true,
  epa: true,
  egrid: true,
  ember: true,
  ipcc: false, // off by default — turn on once you've exported the EFDB file
};

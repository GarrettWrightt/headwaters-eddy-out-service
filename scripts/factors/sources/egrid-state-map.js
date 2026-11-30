// ============================================================
// US STATE -> eGRID2023 subregion(s)
// eGRID2023 has 27 subregions. Most states map to ONE. States that
// physically straddle multiple subregions list ALL of them, dominant first.
//
// EPA does NOT publish an official state->subregion crosswalk because the grid
// doesn't follow state lines. This is a load-based approximation. For
// single-facility precision, confirm by ZIP with EPA Power Profiler:
// https://www.epa.gov/egrid/power-profiler
// ============================================================

export const STATE_TO_SUBREGION = {
  AL: ["SRSO"],
  AK: ["AKGD", "AKMS"],          // Railbelt grid vs remote/misc
  AZ: ["AZNM"],
  AR: ["SRMV"],
  CA: ["CAMX"],
  CO: ["RMPA"],
  CT: ["NEWE"],
  DE: ["RFCE"],
  DC: ["RFCE"],
  FL: ["FRCC"],
  GA: ["SRSO"],
  HI: ["HIOA", "HIMS"],          // Oahu vs other islands
  ID: ["NWPP"],
  IL: ["SRMW", "RFCW"],          // southern IL (MISO) vs northern IL (ComEd/PJM)
  IN: ["RFCW"],
  IA: ["MROW"],
  KS: ["SPNO"],
  KY: ["SRTV", "RFCW"],
  LA: ["SRMV"],
  ME: ["NEWE"],
  MD: ["RFCE"],
  MA: ["NEWE"],
  MI: ["RFCM", "MROE"],          // Lower Peninsula vs Upper Peninsula
  MN: ["MROW"],
  MS: ["SRMV"],
  MO: ["SRMW", "SPNO"],
  MT: ["NWPP", "MROW"],          // western MT vs eastern MT
  NE: ["MROW"],
  NV: ["NWPP", "AZNM"],
  NH: ["NEWE"],
  NJ: ["RFCE"],
  NM: ["AZNM"],
  NY: ["NYUP", "NYCW", "NYLI"],  // Upstate, NYC/Westchester, Long Island
  NC: ["SRVC"],
  ND: ["MROW"],
  OH: ["RFCW"],
  OK: ["SPSO"],
  OR: ["NWPP"],
  PA: ["RFCE", "RFCW"],          // east vs west PA
  RI: ["NEWE"],
  SC: ["SRVC"],
  SD: ["MROW"],
  TN: ["SRTV"],
  TX: ["ERCT", "SPSO", "SRMV", "AZNM"], // ERCOT covers most; panhandle/east/far-west differ
  UT: ["NWPP"],
  VT: ["NEWE"],
  VA: ["SRVC", "RFCE"],
  WA: ["NWPP"],
  WV: ["RFCW"],
  WI: ["MROE", "RFCW"],
  WY: ["RMPA", "NWPP"],
};

// Full subregion acronym -> human name (eGRID2023, 27 subregions)
export const SUBREGION_NAMES = {
  AKGD: "ASCC Alaska Grid",
  AKMS: "ASCC Miscellaneous",
  AZNM: "WECC Southwest",
  CAMX: "WECC California",
  ERCT: "ERCOT All",
  FRCC: "FRCC All",
  HIMS: "HICC Miscellaneous",
  HIOA: "HICC Oahu",
  MROE: "MRO East",
  MROW: "MRO West",
  NEWE: "NPCC New England",
  NWPP: "WECC Northwest",
  NYCW: "NPCC NYC/Westchester",
  NYLI: "NPCC Long Island",
  NYUP: "NPCC Upstate NY",
  RFCE: "RFC East",
  RFCM: "RFC Michigan",
  RFCW: "RFC West",
  RMPA: "WECC Rockies",
  SPNO: "SPP North",
  SPSO: "SPP South",
  SRMV: "SERC Mississippi Valley",
  SRMW: "SERC Midwest",
  SRSO: "SERC South",
  SRTV: "SERC Tennessee Valley",
  SRVC: "SERC Virginia/Carolina",
};

// Resolve a state to subregion(s). Returns { state, subregions:[{acronym,name}], needsDisambiguation }
export function resolveState(stateCode) {
  const code = String(stateCode).toUpperCase().trim();
  const subs = STATE_TO_SUBREGION[code];
  if (!subs) return { state: code, subregions: [], needsDisambiguation: false, error: "Unknown state code" };
  return {
    state: code,
    subregions: subs.map((a) => ({ acronym: a, name: SUBREGION_NAMES[a] || a })),
    needsDisambiguation: subs.length > 1,
  };
}

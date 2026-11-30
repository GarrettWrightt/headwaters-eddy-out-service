/**
 * How the app describes its emission factor library in copy, reports and the assistant.
 * Keep in step with data/factor-library/README.md and scripts/factors/convert_library.py.
 *
 * Wording rule: factors are "published" and "traceable", never "verified".
 * No body verifies emission factor datasets; an auditor checks that each factor
 * comes from a recognised publisher, cites its version, and fits the activity.
 */
export const FACTOR_COUNT_LABEL = "4,500+";
export const FACTOR_LIBRARY_LABEL = `${FACTOR_COUNT_LABEL} traceable emission factors`;

export interface FactorSourceInfo {
  name: string;
  publisher: string;
  version: string;
  covers: string;
  license: string;
  url: string;
  attribution: string;
}

export const FACTOR_SOURCES: FactorSourceInfo[] = [
  {
    name: "Emission Factors Hub 2026",
    publisher: "Cornerstone Sustainability Data Initiative (continuation of the US EPA GHG Emission Factors Hub)",
    version: "2026.01",
    covers: "US fuels, vehicles, eGRID2024 electricity by subregion, steam, business travel, commuting, freight, waste",
    license: "CC BY 4.0",
    url: "https://doi.org/10.5281/zenodo.20403776",
    attribution: "Cornerstone Sustainability Data Initiative (2026). Emission Factors Hub 2026, v2026.01. https://doi.org/10.5281/zenodo.20403776. CC BY 4.0.",
  },
  {
    name: "Supply Chain GHG Emission Factors for US Commodities",
    publisher: "Cornerstone Sustainability Data Initiative (Ingwersen and Young)",
    version: "v1.4.0",
    covers: "US spend-based factors by NAICS industry (2024 USD, purchaser prices)",
    license: "CC BY 4.0",
    url: "https://doi.org/10.5281/zenodo.17202747",
    attribution: "Ingwersen, W. and Young, B. (2025). Supply Chain Greenhouse Gas Emission Factors for U.S. Commodities, v1.4.0. Cornerstone Sustainability Data Initiative. https://doi.org/10.5281/zenodo.17202747. CC BY 4.0.",
  },
  {
    name: "GHG conversion factors 2026",
    publisher: "UK Department for Energy Security and Net Zero (DESNZ)",
    version: "2026 flat file v1.2",
    covers: "UK fuels, refrigerants, vehicles, electricity, travel, hotel stays by country, freight, materials, waste",
    license: "Open Government Licence v3.0",
    url: "https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026",
    attribution: "Department for Energy Security and Net Zero (2026). Greenhouse gas reporting: conversion factors 2026. Contains public sector information licensed under the Open Government Licence v3.0.",
  },
  {
    name: "National Inventory Report 2026, Annexes 6 and 7",
    publisher: "Environment and Climate Change Canada (ECCC)",
    version: "2026 edition",
    covers: "Canadian fuel combustion and provincial electricity intensity",
    license: "Open Government Licence - Canada",
    url: "https://data-donnees.az.ec.gc.ca/data/substances/monitor/canada-s-official-greenhouse-gas-inventory",
    attribution: "Environment and Climate Change Canada (2026). National Inventory Report 1990-2024: Greenhouse Gas Sources and Sinks in Canada. Contains information licensed under the Open Government Licence - Canada.",
  },
  {
    name: "Yearly electricity data",
    publisher: "Ember",
    version: "file dated 2026-11-17",
    covers: "Grid carbon intensity for 209 countries (lifecycle basis; used where no official national factor exists)",
    license: "CC BY 4.0",
    url: "https://ember-energy.org/data/yearly-electricity-data/",
    attribution: "Ember (2026). Yearly electricity data. CC BY 4.0.",
  },
];

export const FACTOR_SOURCES_SHORT =
  "Emission Factors Hub 2026 (EPA methodology, eGRID2024), UK DESNZ 2026, Canada ECCC 2026, Ember, and US supply-chain spend factors";

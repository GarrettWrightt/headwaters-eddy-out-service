# Emission factor library

5,296 emission factors for scope 1, 2 and 3 inventories, copied by script from six open-licensed publisher files. Built 2026-11-30.

| Scope | Factors |
|---|---|
| Scope 1 | 1,825 |
| Scope 2 | 507 |
| Scope 3 | 2,964 |

## Read this first

**No body "GHG Protocol verifies" emission factors.** GHG Protocol publishes accounting standards. It does not certify factor datasets, and its own list of third-party databases says a listing is no endorsement. An auditor checks that each factor comes from a recognised publisher, that you cite the version, and that the factor fits the activity. This library gives you the evidence for the first two. The third is your call, factor by factor.

**Every number came out of a source file by script.** Nobody typed a factor. Each row names the file, sheet and row or cell it came from, plus the SHA-256 of that file. The source files sit in `sources/`.

## Files

| File | Use |
|---|---|
| `emission_factors.json` | The library. Load this into your software. |
| `emission_factors.csv` | Same rows, for Excel and for auditors. |
| `sources/` | The original publisher files, unmodified (Ember is a verbatim subset, see below). |
| `build_factors.py` | Rebuilds the JSON and CSV from `sources/`. |
| `verify_factors.py` | Re-checks all rows against `sources/` with separate code. |

## Sources

| source_id | Publisher and dataset | Version | License | Factors | Covers |
|---|---|---|---|---|---|
| `efhub2026` | Cornerstone, [Emission Factors Hub 2026](https://zenodo.org/records/20403776) | 2026.01, 2026-05-26 | CC BY 4.0 | 1,078 | US scope 1, 2, parts of 3 |
| `scf140` | Cornerstone, [Supply Chain GHG Emission Factors for U.S. Commodities](https://zenodo.org/records/17202747) | v1.4.0, 2025-10-14 | CC BY 4.0 | 1,016 | US scope 3, spend-based by NAICS |
| `desnz2026` | UK DESNZ, [GHG conversion factors 2026](https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026) | flat file v1.2, revised 2026-07-31 | OGL v3.0 | 2,622 | UK scope 1, 2, 3 |
| `eccc_nir2026_a6` | ECCC, [National Inventory Report 2026, Annex 6](https://data-donnees.az.ec.gc.ca/data/substances/monitor/canada-s-official-greenhouse-gas-inventory/D-Emission-Factors?lang=en) | 2026 edition, 2026-04-14 | OGL Canada | 231 | Canada fuel combustion |
| `eccc_nir2026_a7` | ECCC, [National Inventory Report 2026, Annex 7](https://data-donnees.az.ec.gc.ca/data/substances/monitor/canada-s-official-greenhouse-gas-inventory/C-Tables-Electricity-Canada-Provinces-Territories?lang=en) | 2026 edition, 2026-04-14 | OGL Canada | 140 | Canada and provincial electricity |
| `ember2026` | Ember, [Yearly electricity data](https://ember-energy.org/data/yearly-electricity-data/) | file dated 2026-11-17 | CC BY 4.0 | 209 | Grid intensity, 209 countries and economies |

Direct file URLs, DOIs, byte sizes and checksums are in the `sources` block of the JSON.

### File checksums (SHA-256)

| File in `sources/` | Bytes | SHA-256 |
|---|---|---|
| Emission Factors Hub_2026_machine.xlsx | 88,953 | `8861ca5c9aa5e6ccd4da4985409942d5957895c34537703758e325015da203a4` |
| SupplyChainGHGEmissionFactorsv1.4.0.xlsx | 834,887 | `e47f19ba7330d4adfb77bd4663a2964af1c7b77197a74ea17a76434c9434f6b2` |
| ghg-conversion-factors-2026-flat-format-revised.xlsx | 515,426 | `a9a455ab396dae226d510c7be6233748416d490c41a5d20f3dc7a0c45feecd5e` |
| EN_Annex6_Emission_Factors_Tables.xlsx | 953,601 | `e7cacbfb24d95a43816fce4f008068e99917c03cda9b2f53cfa6ca405251adf9` |
| EN_Annex7_Electricity_Intensity.xlsx | 681,111 | `206ebf72ed44a6dad2f986b553345ee432c2fd4f0cdeba0cbede814b202d87bd` |
| ember_yearly_total_generation_2022plus_subset.csv | 139,140 | `9ef82413bdfa66fc786c932f4d68da993810894abf905527f31141f94c905b6a` |

The two Zenodo files match the MD5 values Zenodo lists for them (`5b182fd5288eee05a0102bbfb5fb58e5` and `6dc23409c31157647e92b69809b5c8ee`). DESNZ, ECCC and Ember list no checksums, so the SHA-256 above records what the publisher served on 2026-11-30.

The Ember file is a subset. The original `release_generation_yearly_global.csv` is 16,149,377 bytes with SHA-256 `43db1b75e3ae16eff5fc62a4bfa1f10876efa24af953e0069a939441ea95c616`. The subset holds the header and every "Total generation" line for 2022 onward, copied verbatim.

## How to trace one factor

1. Take a row, for example `efhub2026.stationary.r104`: natural gas, 53.06 kg CO2/mmBtu.
2. Open `sources/` + `source_file`. Confirm its SHA-256 equals `source_file_sha256`.
3. Go to `source_sheet`, row `source_row`. For ECCC rows `source_row` is a cell reference such as `C6`.
4. To confirm the file is the publisher's, download it again from `file_url` in the JSON `sources` block and compare checksums.

To re-check all 5,296 rows:

```
pip install openpyxl
python3 verify_factors.py sources emission_factors.csv     # needs no libraries
python3 build_factors.py sources rebuilt/                   # rebuilds from scratch
```

`verify_factors.py` reads the spreadsheets as raw XML and shares no code with the build script. Last run: 5,296 checked, 5,296 match, 0 mismatch.

## Fields

| Field | Meaning |
|---|---|
| `id` | Stable key built from source, sheet and row. |
| `scope` | Scope 1, Scope 2 or Scope 3. |
| `scope3_category` | GHG Protocol scope 3 category numbers. |
| `scope_basis` | `publisher` when the source file states the scope. `compiler` when this library assigned it. |
| `category`, `subcategory`, `activity`, `detail` | What the factor describes, in the publisher's words. |
| `region_code`, `region_name` | `US`, `US-eGRID-<subregion>`, `GB`, `CA`, `CA-<province>`, or ISO 3166 alpha-3 for Ember. |
| `gas` | `CO2`, `CH4`, `N2O` or `CO2e`. |
| `factor`, `unit`, `unit_numerator`, `unit_denominator` | The value and its unit, as published. No unit conversion applied. |
| `gwp_basis` | GWP set behind a CO2e value, where the source states it. |
| `data_year` | Edition or data year. |
| `source_*` | Publisher, dataset, version, license, landing URL, file, file SHA-256, sheet, row, publisher record id. |
| `notes` | Caveats from the source or from this library. |

`gwp_values` in the JSON holds the 84 AR6 100-year GWPs from the Emission Factors Hub. You need them to turn per-gas factors into CO2e.

## Limits you need to know

1. **Per-gas factors.** The Hub and ECCC give separate CO2, CH4 and N2O factors. Your software must multiply each by a GWP and add them. Do not mix them with CO2e rows.
2. **Scope assignments marked `compiler` are mine.** DESNZ and the Hub state scopes themselves. For NAICS spend factors, ECCC rows, Ember rows and all DESNZ scope 3 category numbers, review the assignment against your own boundary. 238 DESNZ "Managed assets" rows have no category number.
3. **Ember grid factors are lifecycle values per kWh generated.** They include upstream and manufacturing emissions, so they run higher than a direct-emissions scope 2 factor. Use an official national factor where one exists. Use Ember as the fallback, and say so in your methodology.
4. **DESNZ factors describe the UK.** Using them for flights, freight or materials elsewhere is common practice and still a proxy.
5. **International fuel combustion is missing.** For fuels burned outside the US, Canada and UK, the usual source is the IPCC 2006 Guidelines defaults. I did not include them because I could not confirm open-license terms.
6. **Left out on purpose.** Hub non-baseload electricity rates (the Hub says not to use them for inventories), Hub grid-loss percentages and heat contents, DESNZ per-gas breakdown rows, DESNZ "Outside of Scopes" rows, and 78 of the 83 ECCC Annex 6 tables (coal and other fuel tables, industrial process, agriculture, land use, waste).
7. **Spend factors use "with margins".** That suits purchaser prices. The without-margins value sits in `notes`. Prices are 2024 USD, so deflate other years' spend first.
8. **Hub waste factors use AR4 GWPs**, per the Hub's own note. The Hub's GWP table is AR6.
9. **ECCC 2024 electricity values are preliminary.** The 2023 values are included alongside.
10. **The 2026 Hub comes from Cornerstone, not EPA.** EPA's last own edition is January 2025. Cornerstone states it used the same methodology.
11. **45 factors equal zero** in the source files. They are real values, not blanks.
12. **Factors go stale.** DESNZ republishes each June, ECCC each April, Ember twice a month.

## Attribution

The licenses require attribution. Suggested wording:

- Cornerstone Sustainability Data Initiative (2026). Emission Factors Hub 2026, v2026.01. https://doi.org/10.5281/zenodo.20403776. CC BY 4.0.
- Ingwersen, W. and Young, B. (2025). Supply Chain Greenhouse Gas Emission Factors for U.S. Commodities, v1.4.0. Cornerstone Sustainability Data Initiative. https://doi.org/10.5281/zenodo.17202747. CC BY 4.0.
- Department for Energy Security and Net Zero (2026). Greenhouse gas reporting: conversion factors 2026. Contains public sector information licensed under the Open Government Licence v3.0.
- Environment and Climate Change Canada (2026). National Inventory Report 1990-2024: Greenhouse Gas Sources and Sinks in Canada. Contains information licensed under the Open Government Licence - Canada.
- Ember (2026). Yearly electricity data. CC BY 4.0.

## Notes for wiring this into software

- Treat `id` as the primary key. Store `source_id`, `source_version` and `source_file_sha256` with every calculation so a result can be traced to a factor edition.
- Match on `region_code`, `category`, `activity`, `unit_denominator` and `gas`. Reject a match when the activity unit differs from `unit_denominator`.
- Convert units in your own code and log the conversion. The library applies none.
- For per-gas sources, sum `factor x activity x GWP` over CO2, CH4 and N2O using one GWP set per inventory.
- Load new editions as new rows. Keep old rows so prior-year inventories stay reproducible.

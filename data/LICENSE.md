# Data licenses

The emission factor data in this directory comes from openly licensed public
sources. The application code is MIT licensed (see `../LICENSE`); the data keeps
its publishers' licenses below.

- `factor-library/` holds the traceable library: the publishers' original files
  in `factor-library/sources/` (Ember is a verbatim subset), the extracted
  factors as JSON and CSV, and the scripts that build and verify them. See
  `factor-library/README.md`.
- `emission_factors.json` is derived from `factor-library/` by
  `scripts/factors/convert_library.py` (per-gas factors combined into CO2e with
  IPCC AR6 GWPs; grams converted to kilograms).

## Attribution

The licenses require attribution. Use this wording in reports and products
that redistribute the factors:

- Cornerstone Sustainability Data Initiative (2026). Emission Factors Hub 2026,
  v2026.01. https://doi.org/10.5281/zenodo.20403776. CC BY 4.0.
- Ingwersen, W. and Young, B. (2025). Supply Chain Greenhouse Gas Emission
  Factors for U.S. Commodities, v1.4.0. Cornerstone Sustainability Data
  Initiative. https://doi.org/10.5281/zenodo.17202747. CC BY 4.0.
- Department for Energy Security and Net Zero (2026). Greenhouse gas reporting:
  conversion factors 2026. Contains public sector information licensed under
  the Open Government Licence v3.0.
- Environment and Climate Change Canada (2026). National Inventory Report
  1990-2024: Greenhouse Gas Sources and Sinks in Canada. Contains information
  licensed under the Open Government Licence - Canada.
- Ember (2026). Yearly electricity data. CC BY 4.0.

## Licenses

- CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
- Open Government Licence v3.0: https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/
- Open Government Licence - Canada: https://open.canada.ca/en/open-government-licence-canada

Earlier builds of Headwaters shipped Open CEDA 2025 spend factors (CC BY-SA 4.0)
and DEFRA 2025 factors. Neither is in the current library. Factors from those
builds remain only where saved entries reference them.

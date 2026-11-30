# Emission factor library pipeline

```
data/factor-library/          traceable library: publisher files, JSON/CSV, build + verify scripts
        │  scripts/factors/convert_library.py
        ▼
data/emission_factors.json    rows in the app's emission_factors format
        │  server/seed.ts on startup
        ▼
emission_factors table        new version added; older global factors retired
```

## Update the factors

1. Replace `data/factor-library/` with the new library edition (keep `sources/`).
2. Check the library against its source files:

   ```bash
   cd data/factor-library && python3 verify_factors.py sources emission_factors.csv
   ```

3. Convert it from the repository root:

   ```bash
   python3 scripts/factors/convert_library.py
   ```

   The script stops on anything it does not recognise (a new scope category,
   region, gas combination or GWP set) instead of guessing. Extend its mapping
   tables, then rerun.
4. Run the tests (`npx vitest run`) and deploy. On startup the server loads the
   new version, deletes older library factors that no entry uses, and keeps the
   rest inactive so past inventories still show the factor they used.

The library version written to `data/emission_factors.json` ends in a hash of
the converted rows, so any change produces a new version and reloads.

## What the converter does

- Copies CO2e totals as published (UK DESNZ, US spend factors, Ember, Hub waste,
  ECCC electricity).
- Combines per-gas rows (Emission Factors Hub, ECCC fuels) for the same activity,
  region and unit into one factor, using the library's IPCC AR6 GWPs (CH4 27 for
  combustion, N2O 273). Gas masses stay in the CO2/CH4/N2O columns.
- Converts grams to kilograms. No other unit conversion; the app converts the
  user's quantity to the factor's unit at calculation time.
- Labels partial factors: `[CO2 only]` fuel factors and `[CH4 + N2O only]`
  vehicle factors (US and Canadian sources publish these separately).
  Location matching never auto-selects a CH4 + N2O-only factor.
- Gives DESNZ hotel-stay factors the hotel's country, so they match by location.
- Records the library row id(s), source file, SHA-256, sheet, row and license
  on every factor.

Location matching rules live in `shared/locations.ts`.

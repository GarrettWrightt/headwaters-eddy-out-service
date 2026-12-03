#!/usr/bin/env python3
"""
Convert the traceable emission factor library (data/factor-library/) into the
rows Headwaters loads into its emission_factors table (data/emission_factors.json).

Standard library only. Run from the repository root:

    python3 scripts/factors/convert_library.py

What it does, and nothing more:
- Copies CO2e rows as published (DESNZ, supply-chain spend, Ember, Hub waste,
  ECCC electricity). Their gas split is not published, so co2Factor holds the
  CO2e total and ch4Factor/n2oFactor are 0, the convention the app already
  uses for CO2e-only factors.
- Combines per-gas rows (Emission Factors Hub, ECCC Annex 6) that describe the
  same activity, region and unit into one factor. Gas masses stay in
  co2Factor/ch4Factor/n2oFactor (kg of each gas per unit); co2eFactor applies
  the library's AR6 100-year GWPs (CH4 non-fossil for combustion, N2O).
- Converts g to kg where a source publishes grams. No other unit conversion.
- Leaves out ECCC per-gas electricity generation rows; the CO2e generation and
  consumption intensities from the same table are kept.
- Leaves out groups holding a single CH4 or N2O value with no CO2 (ECCC
  petroleum coke and still gas), since they would undercount.

Every output row keeps the library row id(s), source file, checksum, sheet and
row so a calculation can be traced back to the publisher's file.
"""
import hashlib
import json
import sys
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LIBRARY = ROOT / "data" / "factor-library" / "emission_factors.json"
COUNTRIES = ROOT / "shared" / "countries.json"
OUTPUT = ROOT / "data" / "emission_factors.json"

# Library edition label. The written version also carries a hash of the output,
# so any change to the library or this conversion produces a new version. The
# server loads each version once, retires earlier global factors, and keeps any
# that saved entries reference.
LIBRARY_EDITION = "2026.11"

SCOPE_CATEGORY_LABEL = {
    "stationary_combustion": "Stationary Combustion",
    "mobile_combustion": "Mobile Combustion",
    "fugitive_emissions": "Fugitive Emissions",
    "purchased_electricity": "Purchased Electricity",
    "purchased_heat_steam": "Purchased Heat & Steam",
    "cat1_purchased_goods": "Purchased Goods & Services",
    "cat2_capital_goods": "Capital Goods",
    "cat3_fuel_energy": "Fuel & Energy-Related Activities",
    "cat4_upstream_transport": "Upstream Transportation",
    "cat5_waste": "Waste",
    "cat6_business_travel": "Business Travel",
    "cat7_commuting": "Employee Commuting",
    "cat8_upstream_leased": "Upstream Leased Assets",
    "cat13_downstream_leased": "Downstream Leased Assets",
    "cat9_downstream_transport": "Downstream Transportation",
    None: "Leased Assets (category not assigned)",
}

# Scope 3 category numbers in the library -> app scope categories.
# 5,12: waste is entered under category 5; end-of-life of sold products is rare for this user base.
S3_MAP = {
    "1": ["cat1_purchased_goods"],
    "1, 2": ["cat1_purchased_goods", "cat2_capital_goods"],
    "3": ["cat3_fuel_energy"],
    "4, 9": ["cat4_upstream_transport", "cat9_downstream_transport"],
    "4, 9 (3 for own fleet)": ["cat4_upstream_transport", "cat9_downstream_transport"],
    "5": ["cat5_waste"],
    "5, 12": ["cat5_waste"],
    "6": ["cat6_business_travel"],
    "6, 7": ["cat6_business_travel", "cat7_commuting"],
    "6, 7 (3 for own fleet)": ["cat6_business_travel", "cat7_commuting"],
    "7": ["cat7_commuting"],
    # DESNZ "Managed assets" publishes no category number. Assets you lease and operate are
    # Category 8 (upstream leased); assets you own and lease to others are Category 13.
    "": ["cat8_upstream_leased", "cat13_downstream_leased"],
}

# Scope 1 and 2 library categories -> app scope category.
S12_MAP = {
    "Stationary combustion": "stationary_combustion",
    "Fuels": "stationary_combustion",
    "Bioenergy": "stationary_combustion",
    "Mobile combustion": "mobile_combustion",
    "Passenger vehicles": "mobile_combustion",
    "Delivery vehicles": "mobile_combustion",
    "Refrigerant & other": "fugitive_emissions",
    "Purchased electricity": "purchased_electricity",
    "UK electricity": "purchased_electricity",
    "UK electricity for EVs": "purchased_electricity",
    "Managed assets- electricity": None,  # leased assets; DESNZ gives no category number
    "Purchased steam and heat": "purchased_heat_steam",
    "Heat and steam": "purchased_heat_steam",
}

UNIT_MAP = {
    "gallon": "US gallon",
    "short ton": "US short ton",
    "short ton material": "US short ton",
    "short ton-mile": "US short ton-mile",
    "scf": "scf",
    "L": "litre",
    "L fuel": "litre",
    "m3": "m³",
    "kWh generated": "kWh",
    "kWh consumed": "kWh",
    "2024 USD, purchaser price": "USD",
    "Room per night": "room-night",
    "per FTE Working Hour": "FTE working hour",
    "kWh (Gross CV)": "kWh (Gross CV)",
    "kWh (Net CV)": "kWh (Net CV)",
}

SOURCE_LABEL = {
    "efhub2026": ("Cornerstone Emission Factors Hub", "2026"),
    "scf140": ("Cornerstone Supply Chain GHG Factors", "2025"),
    "desnz2026": ("UK DESNZ", "2026"),
    "eccc_nir2026_a6": ("ECCC National Inventory Report", "2026"),
    "eccc_nir2026_a7": ("ECCC National Inventory Report", "2026"),
    "ember2026": ("Ember", None),  # year comes from the row
}

CA_NAMES = {
    "CA": "Canada", "CA-AB": "Alberta", "CA-BC": "British Columbia", "CA-MB": "Manitoba",
    "CA-NB": "New Brunswick", "CA-NL": "Newfoundland and Labrador", "CA-NS": "Nova Scotia",
    "CA-NT": "Northwest Territories", "CA-NU": "Nunavut", "CA-ON": "Ontario",
    "CA-PE": "Prince Edward Island", "CA-QC": "Quebec", "CA-SK": "Saskatchewan", "CA-YT": "Yukon",
}

GRAMS = {"g CO2", "g CH4", "g N2O", "g CO2e"}

# DESNZ publishes hotel stays per destination country; those rows describe that
# country, not the UK, so they carry the hotel's country for location matching.
HOTEL_ALIASES = {"UK": "GB", "UK (London)": "GB", "Hong Kong, China": "HK", "Korea": "KR",
                 "Russian Federation": "RU", "Turkey": "TR", "Vietnam": "VN"}


def fail(msg):
    sys.exit(f"convert_library: {msg}")


def gas_scale(numerator):
    return 0.001 if numerator in GRAMS else 1.0


def sig(x, digits=10):
    return float(f"{x:.{digits}g}")


def main():
    lib = json.loads(LIBRARY.read_text())
    countries = json.loads(COUNTRIES.read_text())
    iso3_to = {c["iso3"]: c for c in countries}
    iso2_to = {c["iso2"]: c for c in countries}
    name_to_iso2 = {c["name"]: c["iso2"] for c in countries}
    gwp = {g["gas"]: g["gwp_100yr"] for g in lib["gwp_values"]}
    GWP_CH4, GWP_N2O = gwp["CH4"], gwp["N2O"]
    if (GWP_CH4, GWP_N2O) != (27, 273):
        fail(f"unexpected GWPs CH4={GWP_CH4} N2O={GWP_N2O}; review before converting")
    sources = {s["source_id"]: s for s in lib["sources"]} if isinstance(lib["sources"], list) else lib["sources"]

    # ECCC per-gas generation intensities duplicate the CO2e generation rows.
    rows = [r for r in lib["factors"]
            if not (r["source_id"] == "eccc_nir2026_a7" and r["gas"] != "CO2e")]

    groups = OrderedDict()
    for r in rows:
        key = (r["source_id"], r["source_sheet"], r["scope"], r["scope3_category"], r["category"],
               r["subcategory"], r["activity"], r["detail"], r["region_code"], r["unit_denominator"],
               r["data_year"], r["gas"] == "CO2e" and r["id"])
        groups.setdefault(key, []).append(r)

    out = []
    skipped = []
    for members in groups.values():
        first = members[0]
        sid = first["source_id"]
        gases = {}
        for m in members:
            if m["gas"] in gases:
                fail(f"duplicate gas {m['gas']} in group starting {first['id']}")
            gases[m["gas"]] = m["factor"] * gas_scale(m["unit_numerator"])

        if "CO2e" in gases:
            co2e = gases["CO2e"]
            co2, ch4, n2o = co2e, 0.0, 0.0
            coverage = "co2e"
        else:
            co2, ch4, n2o = gases.get("CO2", 0.0), gases.get("CH4", 0.0), gases.get("N2O", 0.0)
            co2e = co2 + ch4 * GWP_CH4 + n2o * GWP_N2O
            present = [g for g in ("CO2", "CH4", "N2O") if g in gases]
            coverage = {("CO2", "CH4", "N2O"): "all", ("CO2",): "co2", ("CH4", "N2O"): "ch4_n2o"}.get(tuple(present))
            if not coverage:
                # A lone CH4 or N2O value (ECCC petroleum coke, still gas) is not a usable factor.
                skipped.append(first["id"])
                continue

        # Scope and scope category
        scope = int(first["scope"].split()[-1])
        if scope == 3:
            if first["scope3_category"] not in S3_MAP:
                fail(f"unmapped scope 3 category {first['scope3_category']!r} ({first['id']})")
            cats = S3_MAP[first["scope3_category"]]
        else:
            if first["category"] not in S12_MAP:
                fail(f"unmapped scope {scope} category {first['category']!r} ({first['id']})")
            cats = [S12_MAP[first["category"]]]

        # Region
        rc = first["region_code"]
        if sid == "ember2026":
            c = iso3_to.get(rc) or fail(f"unknown ISO3 {rc}")
            country, region, region_code = c["iso2"], c["name"], c["iso2"]
        elif rc.startswith("US-eGRID-"):
            sub = rc.split("-")[-1]
            country, region, region_code = "US", f"US eGRID {sub} ({first['activity']})", rc
        elif rc == "US":
            country, region, region_code = "US", "United States", "US"
        elif rc.startswith("CA"):
            country, region, region_code = "CA", CA_NAMES[rc] if rc != "CA" else "Canada", rc
        elif rc == "GB" and first["category"] == "Hotel stay":
            iso2 = HOTEL_ALIASES.get(first["activity"]) or name_to_iso2.get(first["activity"])
            if not iso2:
                fail(f"unmapped hotel country {first['activity']!r}")
            country, region, region_code = iso2, iso2_to[iso2]["name"], iso2
        elif rc == "GB":
            country, region, region_code = "GB", "United Kingdom", "GB"
        else:
            fail(f"unknown region {rc}")

        # Activity label
        act, detail = first["activity"], first["detail"]
        if first["category"] == "Purchased electricity" or sid == "ember2026":
            if sid == "ember2026":
                activity = f"Grid electricity: {region} (lifecycle, per kWh generated)"
            elif sid == "eccc_nir2026_a7":
                basis = "consumption intensity" if "Consumption" in act else "generation intensity"
                prelim = ", preliminary" if "preliminary" in (first["notes"] or "") else ""
                activity = f"Grid electricity: {region} ({basis}, {first['data_year']}{prelim})"
            elif rc == "US":
                activity = "Grid electricity: US average (eGRID2024 total output)"
            else:
                activity = f"Grid electricity: eGRID {rc.split('-')[-1]} {act} (eGRID2024 total output)"
        elif first["category"] == "Hotel stay":
            activity = f"Hotel stay: {act}"
        elif sid == "scf140":
            code = detail.replace("Reference USEEIO code", "").strip()
            activity = f"{act} (USEEIO {code})" if code else act
        else:
            show_detail = detail and detail != first["unit_denominator"]
            activity = act + (f" ({detail})" if show_detail else "")
        if coverage == "co2":
            activity += " [CO2 only]"
        elif coverage == "ch4_n2o":
            activity += " [CH4 + N2O only]"

        denom = first["unit_denominator"]
        unit = f"kgCO2e/{UNIT_MAP.get(denom, denom)}"

        src_name, src_year = SOURCE_LABEL[sid]
        if src_year is None:
            src_year = str(first["data_year"])
        source_meta = sources.get(sid, {}) if isinstance(sources, dict) else {}

        gwp_note = {
            "co2e": first["gwp_basis"],
            "all": "AR6 (CH4 27, N2O 273) applied to published gas masses",
            "co2": "n/a: CO2 mass only",
            "ch4_n2o": "AR6 (CH4 27, N2O 273) applied to published gas masses",
        }[coverage]
        gwp_source = "AR6" if coverage in ("all", "ch4_n2o", "co2") else (
            "AR4" if first["gwp_basis"].startswith("AR4") else
            "AR6" if first["gwp_basis"].startswith("AR6") else first["gwp_basis"])

        notes = []
        if coverage == "co2e":
            notes.append("Published as a CO2e total; the gas split is not published.")
        if coverage == "co2":
            notes.append("CO2 only. CH4 and N2O for vehicles are published per vehicle type and vehicle-mile or litre; add them as a separate entry if material.")
        if coverage == "ch4_n2o":
            notes.append("CH4 and N2O only. Fuel CO2 is a separate factor per gallon or litre of fuel.")
        if denom == "short ton material":
            notes.append("Per short ton of material.")
        if sid == "scf140":
            notes.append("2024 USD purchaser prices; deflate spend from other years before use.")
        if first["category"] == "Hotel stay":
            notes.append(f"UK DESNZ factor for hotel stays in {first['activity']}; region set to the hotel's country.")
        if first["notes"]:
            notes.append(first["notes"])
        notes.append(f"GWP: {gwp_note}.")
        notes.append(f"Library: {'; '.join(m['id'] for m in members)}.")
        if first["scope_basis"] != "publisher":
            notes.append(f"Scope assignment: {first['scope_basis']}; review against your boundary.")

        sheet_rows = ", ".join(str(m["source_row"]) for m in members)
        base_id = "+".join(m["id"] for m in members)
        for cat in cats:
            out.append({
                "libraryId": base_id if len(cats) == 1 else f"{base_id}#{cat}",
                "category": SCOPE_CATEGORY_LABEL[cat],
                "subcategory": (first["subcategory"] or first["category"]) if sid != "desnz2026"
                else f"{first['category']}: {first['subcategory']}" if first["subcategory"] else first["category"],
                "scope": scope,
                "scopeCategory": cat,
                "activityType": activity,
                "unit": unit,
                "co2Factor": sig(co2),
                "ch4Factor": sig(ch4),
                "n2oFactor": sig(n2o),
                "co2eFactor": sig(co2e),
                "gasCoverage": coverage,
                "region": region,
                "country": country,
                "regionCode": region_code,
                "source": src_name,
                "sourceYear": src_year,
                "methodology": f"{first['source_dataset']}, {first['source_version']}",
                "isMarketBased": False,
                "isLocationBased": True,
                "gwpSource": gwp_source,
                "notes": " ".join(notes),
                "sourceLicense": first["source_license"],
                "sourceUrl": first["source_url"],
                "sourceFile": first["source_file"],
                "sourceFileSha256": first["source_file_sha256"],
                "sourceLocation": f"{first['source_sheet']}, row {sheet_rows}",
                "dataYear": str(first["data_year"]),
            })

    # Refrigerant and other fugitive gases: emissions = kg released x GWP. The Emission
    # Factors Hub publishes the IPCC AR6 100-year GWP table the rest of the library uses.
    hub = next(r for r in lib["factors"] if r["source_id"] == "efhub2026")
    for g in lib["gwp_values"]:
        if g["source_id"] != "efhub2026" or g["gas"] in ("CO2", "CH4", "N2O"):
            continue
        value = float(g["gwp_100yr"])
        out.append({
            "libraryId": f"efhub2026.gwp.r{g['source_row']}",
            "category": "Fugitive Emissions",
            "subcategory": "Refrigerants and other gases (IPCC AR6 GWP)",
            "scope": 1,
            "scopeCategory": "fugitive_emissions",
            "activityType": f"{g['gas']} released (leak, top-up or disposal)",
            "unit": "kgCO2e/kg",
            "co2Factor": sig(value),
            "ch4Factor": 0,
            "n2oFactor": 0,
            "co2eFactor": sig(value),
            "gasCoverage": "co2e",
            "region": "Global (IPCC AR6)",
            "country": "",
            "regionCode": "GLOBAL",
            "source": "Cornerstone Emission Factors Hub",
            "sourceYear": "2026",
            "methodology": f"{hub['source_dataset']}, {hub['source_version']}: GWPs (100-year)",
            "isMarketBased": False,
            "isLocationBased": False,
            "gwpSource": "AR6",
            "notes": f"Global warming potential of {g['gas']} ({g['basis']}). Multiply kg released (leaked, topped up or not recovered at disposal) by this value. {g['notes']} GWP: AR6. Library: gwp_values row {g['source_row']}.".strip(),
            "sourceLicense": hub["source_license"],
            "sourceUrl": hub["source_url"],
            "sourceFile": hub["source_file"],
            "sourceFileSha256": hub["source_file_sha256"],
            "sourceLocation": f"{g['source_sheet']}, row {g['source_row']}",
            "dataYear": str(hub["data_year"]),
        })

    ids = [r["libraryId"] for r in out]
    if len(ids) != len(set(ids)):
        fail("duplicate libraryId values")
    digest = hashlib.sha256(json.dumps(out, sort_keys=True).encode()).hexdigest()[:8]
    version = f"{LIBRARY_EDITION}-{digest}"
    for r in out:
        r["libraryVersion"] = version
    OUTPUT.write_text(json.dumps({"libraryVersion": version, "count": len(out), "factors": out}, indent=1))
    by_cov = {}
    for r in out:
        by_cov[r["gasCoverage"]] = by_cov.get(r["gasCoverage"], 0) + 1
    if skipped:
        print(f"Skipped {len(skipped)} incomplete gas groups: {', '.join(skipped)}")
    print(f"Library version {version}")
    print(f"Wrote {len(out)} factors to {OUTPUT.relative_to(ROOT)} from {len(rows)} library rows; coverage {by_cov}")


if __name__ == "__main__":
    main()

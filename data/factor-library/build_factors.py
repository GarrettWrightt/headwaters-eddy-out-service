#!/usr/bin/env python3
"""Build emission_factors.json / .csv from the original publisher files.

Usage:  python3 build_factors.py <sources_dir> <out_dir>

Every factor value is copied by this script from a cell in one of the source
files in <sources_dir>. Nothing is typed by hand. Each output row records the
file, sheet and row (or cell) it came from, so an auditor can open the source
file and find the same number.
"""
import csv, hashlib, json, os, re, sys, datetime
import openpyxl
from openpyxl.cell.rich_text import CellRichText, TextBlock

SRC_DIR, OUT_DIR = sys.argv[1], sys.argv[2]
RETRIEVED = "2026-11-30"

SOURCES = {
    "efhub2026": {
        "file_name": "Emission Factors Hub_2026_machine.xlsx",
        "publisher": "Cornerstone Sustainability Data Initiative",
        "dataset": "Emission Factors Hub 2026 (continuation of the U.S. EPA GHG Emission Factors Hub)",
        "version": "2026.01",
        "published": "2026-05-26",
        "license": "CC BY 4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "landing_url": "https://zenodo.org/records/20403776",
        "doi": "https://doi.org/10.5281/zenodo.20403776",
        "file_url": "https://zenodo.org/records/20403776/files/Emission%20Factors%20Hub_2026_machine.xlsx?download=1",
        "publisher_md5": "5b182fd5288eee05a0102bbfb5fb58e5",
        "geography": "United States",
        "note": "Published by Cornerstone using the methodology of the EPA January 2025 release. EPA's own last edition is January 2025.",
    },
    "scf140": {
        "file_name": "SupplyChainGHGEmissionFactorsv1.4.0.xlsx",
        "publisher": "Cornerstone Sustainability Data Initiative",
        "dataset": "Supply Chain Greenhouse Gas Emission Factors for U.S. Commodities",
        "version": "v1.4.0",
        "published": "2025-10-14",
        "license": "CC BY 4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "landing_url": "https://zenodo.org/records/17202747",
        "doi": "https://doi.org/10.5281/zenodo.17202747",
        "file_url": "https://zenodo.org/records/17202747/files/SupplyChainGHGEmissionFactorsv1.4.0.xlsx?download=1",
        "publisher_md5": "6dc23409c31157647e92b69809b5c8ee",
        "geography": "United States",
        "note": "Spend-based factors by 2017 NAICS 6-digit code, in 2024 USD purchaser prices. Successor to the EPA v1.3 dataset.",
    },
    "desnz2026": {
        "file_name": "ghg-conversion-factors-2026-flat-format-revised.xlsx",
        "publisher": "UK Department for Energy Security and Net Zero (DESNZ)",
        "dataset": "Greenhouse gas reporting: conversion factors 2026, flat file",
        "version": "1.2 (flat file revised July 2026)",
        "published": "2026-06-11, flat file revised 2026-07-31",
        "license": "Open Government Licence v3.0",
        "license_url": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
        "landing_url": "https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026",
        "doi": "",
        "file_url": "https://assets.publishing.service.gov.uk/media/6a6c9748862aaf18d9c62ac9/ghg-conversion-factors-2026-flat-format-revised.xlsx",
        "publisher_md5": "",
        "geography": "United Kingdom",
        "note": "Factors describe UK activities. Organisations outside the UK use them where no local factor exists.",
    },
    "eccc_nir2026_a6": {
        "file_name": "EN_Annex6_Emission_Factors_Tables.xlsx",
        "publisher": "Environment and Climate Change Canada (ECCC)",
        "dataset": "National Inventory Report 1990-2024: Greenhouse Gas Sources and Sinks in Canada, Annex 6 Emission Factors",
        "version": "2026 edition",
        "published": "2026-04-14",
        "license": "Open Government Licence - Canada",
        "license_url": "https://open.canada.ca/en/open-government-licence-canada",
        "landing_url": "https://data-donnees.az.ec.gc.ca/data/substances/monitor/canada-s-official-greenhouse-gas-inventory/D-Emission-Factors?lang=en",
        "doi": "",
        "file_url": "https://data-donnees.az.ec.gc.ca/api/file?path=%2Fsubstances%2Fmonitor%2Fcanada-s-official-greenhouse-gas-inventory%2FD-Emission-Factors%2FEN_Annex6_Emission_Factors_Tables.xlsx",
        "publisher_md5": "",
        "geography": "Canada",
        "note": "Only tables A6.1-1, A6.1-3, A6.1-4, A6.1-6 and A6.1-15 are extracted. The workbook holds 83 tables.",
    },
    "eccc_nir2026_a7": {
        "file_name": "EN_Annex7_Electricity_Intensity.xlsx",
        "publisher": "Environment and Climate Change Canada (ECCC)",
        "dataset": "National Inventory Report 1990-2024: Greenhouse Gas Sources and Sinks in Canada, Annex 7 Electricity in Canada: Summary and Intensity Tables",
        "version": "2026 edition",
        "published": "2026-04-14",
        "license": "Open Government Licence - Canada",
        "license_url": "https://open.canada.ca/en/open-government-licence-canada",
        "landing_url": "https://data-donnees.az.ec.gc.ca/data/substances/monitor/canada-s-official-greenhouse-gas-inventory/C-Tables-Electricity-Canada-Provinces-Territories?lang=en",
        "doi": "",
        "file_url": "https://data-donnees.az.ec.gc.ca/api/file?path=%2Fsubstances%2Fmonitor%2Fcanada-s-official-greenhouse-gas-inventory%2FC-Tables-Electricity-Canada-Provinces-Territories%2FEN_Annex7_Electricity_Intensity.xlsx",
        "publisher_md5": "",
        "geography": "Canada",
        "note": "2024 values are marked preliminary by ECCC.",
    },
    "ember2026": {
        "file_name": "ember_yearly_total_generation_2022plus_subset.csv",
        "publisher": "Ember",
        "dataset": "Yearly electricity data, global release (release_generation_yearly_global.csv)",
        "version": "file last modified 2026-11-17",
        "published": "2026-11-17",
        "license": "CC BY 4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "landing_url": "https://ember-energy.org/data/yearly-electricity-data/",
        "doi": "",
        "file_url": "https://files.ember-energy.org/public-downloads/generation/outputs/release_generation_yearly_global.csv",
        "publisher_md5": "",
        "geography": "Global",
        "note": ("The file in sources/ is a subset of the 16,149,377-byte original (sha256 "
                 "43db1b75e3ae16eff5fc62a4bfa1f10876efa24af953e0069a939441ea95c616): the header plus every "
                 "'Total generation' line for years 2022 and later, copied verbatim. Ember intensities are "
                 "lifecycle-based and per kWh generated, see its methodology PDF."),
    },
}

FIELDS = ["id", "scope", "scope3_category", "scope_basis", "category", "subcategory", "activity", "detail",
          "region_code", "region_name", "gas", "factor", "unit", "unit_numerator", "unit_denominator",
          "gwp_basis", "data_year", "source_id", "source_publisher", "source_dataset", "source_version",
          "source_license", "source_url", "source_file", "source_file_sha256", "source_sheet", "source_row",
          "source_record_id", "notes"]

rows, gwps = [], []


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


for sid, s in SOURCES.items():
    p = os.path.join(SRC_DIR, s["file_name"])
    s["file_bytes"] = os.path.getsize(p)
    s["file_sha256"] = sha256(p)
    s["file_md5"] = md5(p)
    s["retrieved"] = RETRIEVED
    if s["publisher_md5"]:
        assert s["publisher_md5"] == s["file_md5"], "checksum mismatch for " + sid
        s["checksum_check"] = "file md5 matches the md5 the publisher lists on Zenodo"
    else:
        s["checksum_check"] = "publisher lists no checksum; sha256 recorded at download"


def slug(x):
    return re.sub(r"[^a-z0-9]+", "-", str(x).lower()).strip("-")


def clean(x):
    if x is None:
        return ""
    return re.sub(r"\s+", " ", str(x).replace("\xa0", " ")).strip()


def add(sid, **kw):
    s = SOURCES[sid]
    f = kw["factor"]
    assert isinstance(f, (int, float)) and not isinstance(f, bool), (sid, kw)
    r = dict.fromkeys(FIELDS, "")
    r.update(kw)
    r.update(source_id=sid, source_publisher=s["publisher"], source_dataset=s["dataset"],
             source_version=s["version"], source_license=s["license"], source_url=s["landing_url"],
             source_file=s["file_name"], source_file_sha256=s["file_sha256"])
    if not r["unit"]:
        r["unit"] = f'{r["unit_numerator"]}/{r["unit_denominator"]}'
    rows.append(r)


# ---------------------------------------------------------------- Emission Factors Hub 2026
def build_hub():
    sid = "efhub2026"
    wb = openpyxl.load_workbook(os.path.join(SRC_DIR, SOURCES[sid]["file_name"]), data_only=True)

    def table(sheet):
        ws = wb[sheet]
        hdr = [clean(c.value) for c in ws[1]]
        for i, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
            d = {h: v for h, v in zip(hdr, row) if h}
            if d.get("Emission Factor") is None and d.get("Global Warming Potential") is None:
                continue
            yield i, d

    def gasunit(d):
        g = clean(d["Greenhouse Gas"])
        num = f'{clean(d["UOM Numerator"])} {g}'
        return g, num, clean(d["UOM Denominator"])

    for i, d in table("Stationary Combustion"):
        g, num, den = gasunit(d)
        cat = clean(d["Emission Source Category"])
        add(sid, id=f"{sid}.stationary.r{i}", scope="Scope 1", scope_basis="publisher",
            category="Stationary combustion", subcategory=cat, activity=clean(d["Emission Source"]),
            region_code="US", region_name="United States", gas=g, factor=d["Emission Factor"],
            unit_numerator=num, unit_denominator=den, gwp_basis="n/a (mass of gas)" if g != "CO2e" else "",
            data_year="2026 edition", source_sheet="Stationary Combustion", source_row=i,
            notes=("Biomass fuel: GHG Protocol asks for biogenic CO2 to be reported separately from the scopes."
                   if "Biomass" in cat and g == "CO2" else ""))
    for i, d in table("Mobile Combustion CO2"):
        g, num, den = gasunit(d)
        add(sid, id=f"{sid}.mobile-co2.r{i}", scope="Scope 1", scope_basis="publisher",
            category="Mobile combustion", subcategory="CO2 by fuel", activity=clean(d["Fuel Type"]),
            region_code="US", region_name="United States", gas=g, factor=d["Emission Factor"],
            unit_numerator=num, unit_denominator=den, gwp_basis="n/a (mass of gas)",
            data_year="2026 edition", source_sheet="Mobile Combustion CO2", source_row=i)
    for i, d in table("Mobile Combustion CH4 N2O"):
        g, num, den = gasunit(d)
        add(sid, id=f"{sid}.mobile-ch4n2o.r{i}", scope="Scope 1", scope_basis="publisher",
            category="Mobile combustion", subcategory=clean(d["Emission Source Category"]),
            activity=f'{clean(d["Vehicle Type"])}, {clean(d["Fuel Type"])}',
            detail=f'Model year {clean(d["Model Year"])}' if clean(d["Model Year"]) else "",
            region_code="US", region_name="United States", gas=g, factor=d["Emission Factor"],
            unit_numerator=num, unit_denominator=den, gwp_basis="n/a (mass of gas)",
            data_year="2026 edition", source_sheet="Mobile Combustion CH4 N2O", source_row=i,
            notes=clean(d.get("Notes (if applicable)")))
    for i, d in table("Electricity"):
        if clean(d["Emission Source"]) != "Total Output":
            continue  # non-baseload rates and grid-loss percentages are left out, see README
        g, num, den = gasunit(d)
        code = clean(d["eGRID Subregion Acronym"])
        add(sid, id=f"{sid}.electricity.r{i}", scope="Scope 2", scope_basis="publisher",
            category="Purchased electricity", subcategory="eGRID subregion, total output rate (location-based)",
            activity=clean(d["eGRID Subregion Name"]) or code,
            region_code="US" if code == "US Average" else f"US-eGRID-{code}",
            region_name=clean(d["eGRID Subregion Name"]) or code, gas=g, factor=d["Emission Factor"],
            unit_numerator=num, unit_denominator=den, gwp_basis="n/a (mass of gas)",
            data_year="eGRID2024", source_sheet="Electricity", source_row=i)
    for i, d in table("Steam and Heat"):
        g, num, den = gasunit(d)
        add(sid, id=f"{sid}.steam-heat.r{i}", scope="Scope 2", scope_basis="publisher",
            category="Purchased steam and heat", subcategory="", activity=clean(d["Emission Source"]),
            region_code="US", region_name="United States", gas=g, factor=d["Emission Factor"],
            unit_numerator=num, unit_denominator=den, gwp_basis="n/a (mass of gas)",
            data_year="2026 edition", source_sheet="Steam and Heat", source_row=i,
            notes="Source assumes natural gas fuel at 80 percent thermal efficiency.")
    for sheet, key, cats, label in [
        ("Scope 3 Cat 4, 9 Transport ", "s3-transport", "4, 9", "Upstream and downstream transportation and distribution"),
        ("Scope 3 Cat 6, 7 Travel", "s3-travel", "6, 7", "Business travel and employee commuting"),
    ]:
        for i, d in table(sheet):
            g, num, den = gasunit(d)
            add(sid, id=f"{sid}.{key}.r{i}", scope="Scope 3", scope3_category=cats, scope_basis="publisher",
                category=label, subcategory="", activity=clean(d["Vehicle Type"]),
                region_code="US", region_name="United States", gas=g, factor=d["Emission Factor"],
                unit_numerator=num, unit_denominator=den, gwp_basis="n/a (mass of gas)",
                data_year="2026 edition", source_sheet=sheet, source_row=i)
    for i, d in table("Scope 3 Cat 5 Waste"):
        g, num, den = gasunit(d)
        add(sid, id=f"{sid}.s3-waste.r{i}", scope="Scope 3", scope3_category="5, 12", scope_basis="publisher",
            category="Waste generated in operations and end-of-life treatment",
            subcategory=clean(d["Emission Source"]), activity=clean(d["Emission Source Category"]),
            region_code="US", region_name="United States", gas=g, factor=d["Emission Factor"],
            unit_numerator=num, unit_denominator=den, gwp_basis="AR4 (per source note)",
            data_year="2026 edition", source_sheet="Scope 3 Cat 5 Waste", source_row=i, notes=clean(d.get("Notes")))
    for i, d in table("GWPs (100-year)"):
        gwps.append({"gas": clean(d["Chemical Formula or Industrial Designation"]),
                     "gwp_100yr": d["Global Warming Potential"], "basis": "IPCC AR6, per source footnote",
                     "notes": clean(d.get("Notes (if applicable)")), "source_id": sid,
                     "source_sheet": "GWPs (100-year)", "source_row": i})


# ---------------------------------------------------------------- Supply chain factors v1.4.0
def build_scf():
    sid = "scf140"
    wb = openpyxl.load_workbook(os.path.join(SRC_DIR, SOURCES[sid]["file_name"]), read_only=True, data_only=True)
    ws = wb["CO2e"]
    it = ws.iter_rows(values_only=True)
    hdr = [clean(h) for h in next(it)]
    assert hdr[:8] == ["2017 NAICS Code", "2017 NAICS Title", "GHG", "Unit",
                       "Supply Chain Emission Factors without Margins", "Margins of Supply Chain Emission Factors",
                       "Supply Chain Emission Factors with Margins", "Reference USEEIO Code"], hdr
    for i, r in enumerate(it, start=2):
        if r[0] is None:
            continue
        code, title, ghg, unit, sef, mef, tot, useeio = r[:8]
        add(sid, id=f"{sid}.naics.{code}", scope="Scope 3", scope3_category="1, 2", scope_basis="compiler",
            category="Purchased goods and services, capital goods (spend-based)", subcategory=f"NAICS {str(code)[:2]}",
            activity=clean(title), detail=f"Reference USEEIO code {clean(useeio)}",
            region_code="US", region_name="United States", gas="CO2e", factor=tot,
            unit=clean(unit), unit_numerator="kg CO2e", unit_denominator="2024 USD, purchaser price",
            gwp_basis="AR6 GWP-100 (per Zenodo record description)", data_year="2024 USD",
            source_sheet="CO2e", source_row=i, source_record_id=str(code),
            notes=f"Factor is 'Supply Chain Emission Factors with Margins'. Without margins: {sef}. Margins: {mef}.")


# ---------------------------------------------------------------- DESNZ 2026
DESNZ_S3 = {
    "Business travel- air": "6", "Business travel- land": "6", "Business travel- sea": "6", "Hotel stay": "6",
    "WTT- business travel- air": "6", "WTT- business travel- sea": "6",
    "Freighting goods": "4, 9", "WTT- delivery vehs & freight": "4, 9 (3 for own fleet)",
    "Homeworking": "7", "Material use": "1", "Water supply": "1", "Waste disposal": "5, 12", "Water treatment": "5",
    "Transmission and distribution": "3", "UK electricity T&D for EVs": "3", "WTT- UK electricity": "3",
    "WTT- bioenergy": "3", "WTT- fuels": "3", "WTT- heat and steam": "3",
    "WTT- pass vehs & travel- land": "6, 7 (3 for own fleet)",
}


def build_desnz():
    sid = "desnz2026"
    wb = openpyxl.load_workbook(os.path.join(SRC_DIR, SOURCES[sid]["file_name"]), read_only=True, data_only=True)
    ws = wb["Factors by Category"]
    hdr_row = None
    for i, r in enumerate(ws.iter_rows(values_only=True), start=1):
        if hdr_row is None:
            if r and r[0] == "ID":
                assert list(r[:10]) == ["ID", "Scope", "Level 1", "Level 2", "Level 3", "Level 4", "Column Text",
                                        "UOM", "GHG/Unit", "GHG Conversion Factor 2026"], r
                hdr_row = i
            continue
        fid, scope, l1, l2, l3, l4, coltext, uom, ghg, val = r[:10]
        if fid is None or ghg != "kg CO2e" or val is None or scope not in ("Scope 1", "Scope 2", "Scope 3"):
            continue  # per-gas breakdowns, blanks, energy conversions and 'Outside of Scopes' are left out
        add(sid, id=f"{sid}.{fid}", scope=scope, scope3_category=DESNZ_S3.get(clean(l1), "") if scope == "Scope 3" else "",
            scope_basis="publisher (scope); compiler (scope 3 category)" if scope == "Scope 3" else "publisher",
            category=clean(l1), subcategory=clean(l2), activity=clean(l3) or clean(l2),
            detail="; ".join(x for x in (clean(l4), clean(coltext)) if x),
            region_code="GB", region_name="United Kingdom", gas="CO2e", factor=val,
            unit_numerator="kg CO2e", unit_denominator=clean(uom),
            gwp_basis="see DESNZ 2026 methodology paper", data_year="2026 reporting year",
            source_sheet="Factors by Category", source_row=i, source_record_id=str(fid))


# ---------------------------------------------------------------- ECCC NIR 2026
def rt(cell):
    """Return (text without superscript footnote marks, footnote marks)."""
    v = cell.value
    if v is None:
        return "", ""
    if isinstance(v, CellRichText):
        txt, fn = "", ""
        for p in v:
            if isinstance(p, TextBlock):
                if getattr(p.font, "vertAlign", None) == "superscript":
                    fn += p.text
                else:
                    txt += p.text
            else:
                txt += str(p)
        return txt, fn
    if cell.font is not None and cell.font.vertAlign == "superscript":
        return "", str(v)
    return (v if isinstance(v, str) else v), ""


def num(v):
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return v
    s = str(v).replace("\xa0", "").replace(" ", "").replace(",", "")
    try:
        return float(s) if re.fullmatch(r"[0-9]*\.?[0-9]+(e-?[0-9]+)?", s) else None
    except ValueError:
        return None


PROV = {"Canada": "CA", "BC": "CA-BC", "AB": "CA-AB", "SK": "CA-SK", "MB": "CA-MB", "QC": "CA-QC", "ON": "CA-ON",
        "NB": "CA-NB", "NS": "CA-NS", "PE": "CA-PE", "NL": "CA-NL", "YT": "CA-YT", "NT": "CA-NT", "NU": "CA-NU"}
PROV_NAMES = {"Canada": "CA", "Newfoundland and Labrador": "CA-NL", "Prince Edward Island": "CA-PE",
              "Nova Scotia": "CA-NS", "New Brunswick": "CA-NB", "Quebec": "CA-QC", "Ontario": "CA-ON",
              "Manitoba": "CA-MB", "Saskatchewan": "CA-SK", "Alberta": "CA-AB", "British Columbia": "CA-BC",
              "Yukon": "CA-YT", "Northwest Territories": "CA-NT", "Nunavut": "CA-NU"}


def build_eccc_a6():
    sid = "eccc_nir2026_a6"
    wb = openpyxl.load_workbook(os.path.join(SRC_DIR, SOURCES[sid]["file_name"]), rich_text=True)

    # Table A6.1-1: CO2 for marketable natural gas by province, latest year row
    sheet = "Table A6.1–1"
    ws = wb[sheet]
    title = clean(rt(ws["B1"])[0])
    hdr_row = next(r for r in range(1, 10) if "BC" in [clean(rt(ws.cell(r, c))[0]) for c in range(3, ws.max_column + 1)])
    hdr = {c: clean(rt(ws.cell(hdr_row, c))[0]) for c in range(3, ws.max_column + 1)}
    yr_row = max(r for r in range(hdr_row + 1, ws.max_row + 1) if num(rt(ws.cell(r, 2))[0]) and 1990 <= num(rt(ws.cell(r, 2))[0]) <= 2100)
    year = int(num(rt(ws.cell(yr_row, 2))[0]))
    for c, h in hdr.items():
        if h not in PROV:
            continue
        cell = ws.cell(yr_row, c)
        v = num(rt(cell)[0])
        if v is None:
            continue
        add(sid, id=f"{sid}.a6-1-1.{cell.coordinate}", scope="Scope 1", scope_basis="compiler",
            category="Stationary combustion", subcategory=title, activity="Marketable natural gas",
            region_code=PROV[h], region_name=h, gas="CO2", factor=v, unit_numerator="g CO2", unit_denominator="m3",
            gwp_basis="n/a (mass of gas)", data_year=str(year), source_sheet=sheet, source_row=cell.coordinate)

    # label x gas tables
    for sheet, unit_den, cat in [("Table A6.1–3", "L", "Stationary combustion"),
                                 ("Table A6.1–4", "m3", "Stationary combustion"),
                                 ("Table A6.1–6", "L", "Stationary combustion"),
                                 ("Table A6.1–15", "L fuel", "Mobile combustion")]:
        ws = wb[sheet]
        title = clean(rt(ws["B1"])[0])
        gas_cols, hdr_row = {}, None
        for r in range(2, 8):
            found = {c: clean(rt(ws.cell(r, c))[0]) for c in range(3, ws.max_column + 1)}
            found = {c: g for c, g in found.items() if g in ("CO2", "CH4", "N2O")}
            if found:
                gas_cols, hdr_row = found, r
                break
        assert gas_cols, sheet
        path = []
        for r in range(hdr_row + 1, ws.max_row + 1):
            lc = ws.cell(r, 2)
            raw_label, _ = rt(lc)
            raw_label = "" if raw_label is None else str(raw_label)
            if clean(raw_label).startswith("Notes"):
                break
            if not clean(raw_label):
                continue
            lead = len(raw_label) - len(raw_label.lstrip(" "))
            level = lead // 2 if lead else (1 if (lc.alignment.indent or 0) > 0 else 0)
            label = clean(raw_label)
            vals = {c: num(rt(ws.cell(r, c))[0]) for c in gas_cols}
            if all(v is None for v in vals.values()) and all(clean(rt(ws.cell(r, c))[0]) == "" for c in gas_cols):
                path = path[:level] + [label]
                continue
            full = path[:level] + [label]
            for c, g in gas_cols.items():
                if vals[c] is None:
                    continue
                cell = ws.cell(r, c)
                add(sid, id=f"{sid}.{slug(sheet.replace('Table ', ''))}.{cell.coordinate}", scope="Scope 1",
                    scope_basis="compiler", category=cat, subcategory=title,
                    activity=" > ".join(full), region_code="CA", region_name="Canada", gas=g, factor=vals[c],
                    unit_numerator=f"g {g}", unit_denominator=unit_den, gwp_basis="n/a (mass of gas)",
                    data_year="NIR 2026 edition", source_sheet=sheet, source_row=cell.coordinate)


def build_eccc_a7():
    sid = "eccc_nir2026_a7"
    wb = openpyxl.load_workbook(os.path.join(SRC_DIR, SOURCES[sid]["file_name"]), rich_text=True)
    wanted = [("CO2 intensity (g CO2 / kWh)", "CO2", "g CO2", "kWh generated", "Generation intensity"),
              ("CH4 intensity (g CH4 / kWh)", "CH4", "g CH4", "kWh generated", "Generation intensity"),
              ("N2O intensity (g N2O / kWh)", "N2O", "g N2O", "kWh generated", "Generation intensity"),
              ("Generation Intensity (g CO2 eq / kWh)", "CO2e", "g CO2e", "kWh generated", "Generation intensity"),
              ("Consumption Intensity (g CO2 eq / kWh)", "CO2e", "g CO2e", "kWh consumed", "Consumption intensity")]
    for ws in wb.worksheets:
        if not ws.title.startswith("Table A7"):
            continue
        title = clean(rt(ws["B1"])[0])
        m = re.search(r"Details for (?:the )?(.+)$", title)
        assert m and m.group(1) in PROV_NAMES, title
        name = m.group(1)
        ycols = {}
        for hr in range(1, 8):
            for c in range(3, ws.max_column + 1):
                y = num(rt(ws.cell(hr, c))[0])
                if y in (2023, 2024):
                    ycols[int(y)] = c
            if ycols:
                break
        assert set(ycols) == {2023, 2024}, (ws.title, ycols)
        for r in range(hr + 1, ws.max_row + 1):
            label = clean(rt(ws.cell(r, 2))[0])
            for want, gas, un, ud, sub in wanted:
                if label != want:
                    continue
                for y, c in ycols.items():
                    cell = ws.cell(r, c)
                    v = num(rt(cell)[0])
                    if v is None:
                        continue
                    add(sid, id=f"{sid}.{slug(ws.title.replace('Table ', ''))}.{cell.coordinate}", scope="Scope 2",
                        scope_basis="compiler", category="Purchased electricity", subcategory=sub, activity=label,
                        region_code=PROV_NAMES[name], region_name=name, gas=gas, factor=v,
                        unit_numerator=un, unit_denominator=ud, gwp_basis="see NIR 2026" if gas == "CO2e" else "n/a (mass of gas)",
                        data_year=str(y), source_sheet=ws.title, source_row=cell.coordinate,
                        notes=("2024 data marked preliminary by ECCC. " if y == 2024 else "") +
                              ("Consumption intensity includes unallocated energy (losses) and SF6, per source."
                               if sub == "Consumption intensity" else ""))


# ---------------------------------------------------------------- Ember
def build_ember():
    sid = "ember2026"
    path = os.path.join(SRC_DIR, SOURCES[sid]["file_name"])
    with open(path, encoding="utf-8", newline="") as f:
        rd = list(csv.reader(f))
    hdr = rd[0]
    ix = {h: i for i, h in enumerate(hdr)}
    assert "Emissions intensity (gCO2e/kWh)" in ix and "ISO 3 code" in ix
    latest = {}
    for line_no, r in enumerate(rd[1:], start=2):
        if r[ix["Area type"]] != "Country or economy" or r[ix["Electricity source"]] != "Total generation":
            continue
        if r[ix["Emissions intensity (gCO2e/kWh)"]] == "":
            continue
        key = r[ix["ISO 3 code"]] or r[ix["Area"]]
        if key not in latest or int(r[ix["Year"]]) > int(latest[key][1][ix["Year"]]):
            latest[key] = (line_no, r)
    for key, (line_no, r) in sorted(latest.items()):
        add(sid, id=f"{sid}.{slug(key)}.{r[ix['Year']]}", scope="Scope 2", scope_basis="compiler",
            category="Purchased electricity", subcategory="Country grid average, lifecycle basis",
            activity="Total generation", region_code=r[ix["ISO 3 code"]], region_name=r[ix["Area"]],
            gas="CO2e", factor=float(r[ix["Emissions intensity (gCO2e/kWh)"]]),
            unit_numerator="g CO2e", unit_denominator="kWh generated", gwp_basis="100-year (per Ember methodology)",
            data_year=r[ix["Year"]], source_sheet="(csv)", source_row=line_no,
            notes="Lifecycle intensity per kWh generated. It runs higher than a direct-emissions grid factor. "
                  "Prefer an official national grid factor where one exists.")


build_hub(); build_scf(); build_desnz(); build_eccc_a6(); build_eccc_a7(); build_ember()

ids = [r["id"] for r in rows]
assert len(ids) == len(set(ids)), "duplicate ids"
os.makedirs(OUT_DIR, exist_ok=True)
with open(os.path.join(OUT_DIR, "emission_factors.csv"), "w", encoding="utf-8", newline="") as f:
    w = csv.DictWriter(f, fieldnames=FIELDS)
    w.writeheader()
    w.writerows(rows)
doc = {
    "schema_version": "1.0",
    "generated": datetime.date.today().isoformat(),
    "description": "Emission factors copied by script from open-licensed publisher files. See README.md.",
    "fields": FIELDS,
    "sources": SOURCES,
    "gwp_values": gwps,
    "factor_count": len(rows),
    "factors": rows,
}
with open(os.path.join(OUT_DIR, "emission_factors.json"), "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=1)

from collections import Counter
print("factors:", len(rows), "gwps:", len(gwps))
for k, v in sorted(Counter((r["source_id"], r["scope"]) for r in rows).items()):
    print(" ", k, v)
print(Counter(r["scope"] for r in rows))

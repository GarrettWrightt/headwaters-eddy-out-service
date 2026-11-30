#!/usr/bin/env python3
"""Re-check every row of emission_factors.csv against the source files.

Usage:  python3 verify_factors.py <sources_dir> <emission_factors.csv>

This checker does not share code with build_factors.py. It reads the .xlsx
files as raw XML (zip + ElementTree, no spreadsheet library), goes to the sheet
and row or cell each factor claims to come from, and compares the number. It
also re-computes each source file's SHA-256 and compares it with the value
stored on the row.
"""
import csv, hashlib, re, sys, zipfile
import xml.etree.ElementTree as ET

SRC, CSV = sys.argv[1], sys.argv[2]
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}
M = "{%s}" % NS["m"]


def run_text(si):
    """Text of a shared-string item, skipping superscript runs (footnote marks)."""
    out = ""
    runs = si.findall("m:r", NS)
    if not runs:
        return "".join(t.text or "" for t in si.findall("m:t", NS))
    for r in runs:
        va = r.find("m:rPr/m:vertAlign", NS)
        if va is not None and va.get("val") == "superscript":
            continue
        out += "".join(t.text or "" for t in r.findall("m:t", NS))
    return out


class Book:
    def __init__(self, path):
        self.z = zipfile.ZipFile(path)
        self.ss = []
        if "xl/sharedStrings.xml" in self.z.namelist():
            root = ET.fromstring(self.z.read("xl/sharedStrings.xml"))
            self.ss = [run_text(si) for si in root.findall("m:si", NS)]
        wb = ET.fromstring(self.z.read("xl/workbook.xml"))
        rels = ET.fromstring(self.z.read("xl/_rels/workbook.xml.rels"))
        rid = {r.get("Id"): r.get("Target") for r in rels}
        self.sheets = {}
        for s in wb.find("m:sheets", NS):
            t = rid[s.get("{%s}id" % NS["r"])]
            self.sheets[s.get("name")] = t.lstrip("/") if t.startswith("/") else "xl/" + t
        self.cache = {}

    def cells(self, sheet):
        if sheet not in self.cache:
            root = ET.fromstring(self.z.read(self.sheets[sheet]))
            d = {}
            for c in root.iter(M + "c"):
                v = c.find("m:v", NS)
                t = c.get("t")
                if t == "s" and v is not None:
                    val = self.ss[int(v.text)]
                elif t == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter(M + "t"))
                elif v is not None:
                    val = v.text
                else:
                    val = None
                d[c.get("r")] = val
            self.cache[sheet] = d
        return self.cache[sheet]


def tonum(v):
    if v is None:
        return None
    s = str(v).replace("\xa0", "").replace(" ", "").replace(",", "")
    try:
        return float(s)
    except ValueError:
        return None


def same(a, b):
    return a is not None and b is not None and abs(a - b) <= 1e-9 * max(1.0, abs(a), abs(b))


def col_of(cells, header, row=1):
    for ref, v in cells.items():
        m = re.fullmatch(r"([A-Z]+)(\d+)", ref)
        if m and int(m.group(2)) == row and v is not None and v.strip() == header:
            return m.group(1)
    raise KeyError(header)


rows = list(csv.DictReader(open(CSV, encoding="utf-8", newline="")))
books, shas, ember = {}, {}, None
ok = bad = 0
problems = []
for r in rows:
    f = r["source_file"]
    path = f"{SRC}/{f}"
    if f not in shas:
        shas[f] = hashlib.sha256(open(path, "rb").read()).hexdigest()
    if shas[f] != r["source_file_sha256"]:
        bad += 1; problems.append((r["id"], "sha256 mismatch")); continue
    want = float(r["factor"])
    sid = r["source_id"]
    if sid == "ember2026":
        if ember is None:
            ember = list(csv.reader(open(path, encoding="utf-8", newline="")))
        line = ember[int(r["source_row"]) - 1]
        h = ember[0]
        got = tonum(line[h.index("Emissions intensity (gCO2e/kWh)")])
        extra = line[h.index("ISO 3 code")] == r["region_code"] and line[h.index("Year")] == r["data_year"]
    else:
        if f not in books:
            books[f] = Book(path)
        cells = books[f].cells(r["source_sheet"])
        if sid == "efhub2026":
            got = tonum(cells.get(col_of(cells, "Emission Factor") + r["source_row"]))
            extra = True
        elif sid == "scf140":
            got = tonum(cells.get("G" + r["source_row"]))
            extra = tonum(cells.get("A" + r["source_row"])) == float(r["source_record_id"])
        elif sid == "desnz2026":
            got = tonum(cells.get("J" + r["source_row"]))
            extra = cells.get("A" + r["source_row"]) == r["source_record_id"] and cells.get("I" + r["source_row"]) == "kg CO2e"
        else:  # ECCC: source_row holds the cell reference
            got = tonum(cells.get(r["source_row"]))
            extra = True
    if same(got, want) and extra:
        ok += 1
    else:
        bad += 1; problems.append((r["id"], f"csv={want} source={got} keymatch={extra}"))

print(f"rows checked: {len(rows)}  match: {ok}  mismatch: {bad}")
for p in problems[:25]:
    print("  ", p)
sys.exit(1 if bad else 0)

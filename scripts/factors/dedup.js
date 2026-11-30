import crypto from "crypto";

// A factor is "the same factor" if it describes the same activity, unit, region,
// scope, gas, and source FAMILY. Year/version is deliberately EXCLUDED so that
// DEFRA 2024 and DEFRA 2025 of the same activity collide -> the upsert keeps the
// NEWER published_year (your chosen rule: "Replace mine with the newer one").
//
// eGRID rows include the subregion in the region field, so CAMX vs NWPP stay
// distinct automatically.

export function makeDedupHash(f) {
  const norm = (s) =>
    String(s ?? "")
      .toLowerCase()
      .trim()
      .replace(/\s+/g, " ")
      .replace(/[^\w ]/g, ""); // strip punctuation: "Diesel," === "Diesel"

  const key = [
    norm(f.activity),
    norm(f.unit),
    norm(f.region),
    f.scope ?? "",
    f.scope3_category ?? "",
    norm(f.gas),
    norm(f.source), // source family keeps DEFRA & EPA versions of same activity separate
  ].join("|");

  return crypto.createHash("sha256").update(key).digest("hex");
}

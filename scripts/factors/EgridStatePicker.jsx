import { useState } from "react";

// State picker for eGRID. User selects a state -> if it maps to one subregion
// we fetch the factor directly; if multiple, we ask which subregion.
// Assumes the egrid-routes.js endpoints are mounted on your API.

const STATES = ["AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID",
"IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV",
"NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT",
"VT","VA","WA","WV","WI","WY"];

export default function EgridStatePicker({ onFactor }) {
  const [state, setState] = useState("");
  const [subregions, setSubregions] = useState([]);
  const [needsPick, setNeedsPick] = useState(false);
  const [factor, setFactor] = useState(null);
  const [loading, setLoading] = useState(false);

  async function pickState(s) {
    setState(s); setFactor(null); setNeedsPick(false); setSubregions([]);
    if (!s) return;
    setLoading(true);
    const r = await fetch(`/egrid/state/${s}`).then((x) => x.json());
    setLoading(false);
    if (!r.subregions?.length) return;
    setSubregions(r.subregions);
    if (r.needsDisambiguation) setNeedsPick(true);
    else fetchFactor(r.subregions[0].acronym);
  }

  async function fetchFactor(acr) {
    setLoading(true);
    const f = await fetch(`/egrid/factor/${acr}`).then((x) => x.json());
    setLoading(false);
    setFactor(f); setNeedsPick(false);
    onFactor?.(f);
  }

  return (
    <div style={{ maxWidth: 520, fontFamily: "system-ui, sans-serif" }}>
      <label style={{ fontWeight: 600 }}>Select state for grid electricity factor</label>
      <select value={state} onChange={(e) => pickState(e.target.value)}
        style={{ display: "block", width: "100%", padding: 8, marginTop: 6, borderRadius: 6 }}>
        <option value="">— choose a state —</option>
        {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>

      {loading && <p style={{ color: "#888" }}>Loading…</p>}

      {needsPick && (
        <div style={{ marginTop: 12, padding: 12, background: "#fff8e1", borderRadius: 8 }}>
          <div style={{ fontSize: 13, marginBottom: 6 }}>
            {state} spans multiple eGRID subregions. Which one is the facility in?
          </div>
          {subregions.map((s) => (
            <button key={s.acronym} onClick={() => fetchFactor(s.acronym)}
              style={{ display: "block", width: "100%", textAlign: "left", padding: 8,
                margin: "4px 0", borderRadius: 6, border: "1px solid #ddd", cursor: "pointer" }}>
              <strong>{s.acronym}</strong> — {s.name}
            </button>
          ))}
        </div>
      )}

      {factor && (
        <div style={{ marginTop: 12, padding: 12, background: "#f0f7f0", borderRadius: 8 }}>
          <div><strong>{factor.activity}</strong></div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{factor.factor} {factor.unit}</div>
          <div style={{ fontSize: 12, color: "#666", marginTop: 6 }}>
            {factor.source} {factor.source_version} · {factor.license} · {factor.published_year}
          </div>
        </div>
      )}
    </div>
  );
}

import express from "express";
import pg from "pg";
import { resolveState } from "./sources/egrid-state-map.js";

// Drop these routes into the Express app (server/routes.ts).
// GET /egrid/state/:state        -> subregion(s) for a state (+ disambiguation flag)
// GET /egrid/factor/:subregion   -> the actual eGRID factor row for one subregion

const router = express.Router();
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

router.get("/egrid/state/:state", (req, res) => {
  const result = resolveState(req.params.state);
  if (result.error) return res.status(400).json(result);
  // If one subregion, the client can go straight to /egrid/factor/:acronym.
  // If multiple, client should prompt the user to pick.
  res.json(result);
});

router.get("/egrid/factor/:subregion", async (req, res) => {
  const acr = String(req.params.subregion).toUpperCase().trim();
  const { rows } = await pool.query(
    `SELECT activity, factor, unit, source, source_version, source_url, license,
            published_year, egrid_subregion
     FROM emission_factors
     WHERE egrid_subregion = $1
     ORDER BY published_year DESC
     LIMIT 1`,
    [acr]
  );
  if (!rows.length) return res.status(404).json({ error: `No factor for ${acr}` });
  res.json(rows[0]);
});

export default router;

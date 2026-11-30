import { randomBytes } from "crypto";
import { pool } from "./db";

/**
 * Make sure SESSION_SECRET is set before the app loads.
 *
 * An environment variable always wins. Without one, the server uses a random
 * secret generated once and stored in the app_secrets table, so a fresh deploy
 * needs no hand-made secret and every server instance shares the same value.
 * Anyone who can read the database could forge sessions with it, but they
 * could already read the session table itself.
 */
export async function ensureSessionSecret(): Promise<"environment" | "database"> {
  if (process.env.SESSION_SECRET) return "environment";
  const client = await pool.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS app_secrets (
      name text PRIMARY KEY,
      value text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    )`);
    // ON CONFLICT keeps the first value when several instances start at once.
    await client.query(
      "INSERT INTO app_secrets (name, value) VALUES ('session_secret', $1) ON CONFLICT (name) DO NOTHING",
      [randomBytes(48).toString("hex")],
    );
    const { rows } = await client.query("SELECT value FROM app_secrets WHERE name = 'session_secret'");
    process.env.SESSION_SECRET = rows[0].value;
    return "database";
  } finally {
    client.release();
  }
}

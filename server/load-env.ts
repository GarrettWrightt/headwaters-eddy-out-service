// Load variables from a local .env file when one exists (Node 20.12+).
// Hosts that inject environment variables directly do not need the file.
// Imported first by every entry point so DATABASE_URL is set before ./db loads.
import { existsSync } from "node:fs";

if (existsSync(".env") && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(".env");
}

// Load variables from a local .env file when one exists (Node 20.12+), then fill
// in settings a hosting platform already provides under other names.
// Imported first by every entry point so DATABASE_URL is set before ./db loads.
import { existsSync } from "node:fs";
import { applyPlatformDefaults } from "./platform-env";

if (existsSync(".env") && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(".env");
}

applyPlatformDefaults(process.env);

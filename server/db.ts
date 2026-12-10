import { Pool as PgPool, type Pool as PgPoolType } from "pg";
import { drizzle as drizzleNodePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool as NeonPool, neonConfig } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import ws from "ws";
import * as schema from "@shared/schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set.");
}

const connectionString = process.env.DATABASE_URL;

// Connecting to Neon with the plain TCP driver (node-postgres) can fail the TLS
// handshake inside a Vercel serverless function: "Client network socket
// disconnected before secure TLS connection was established". Neon's own driver
// connects over a WebSocket built for that runtime, so use it whenever the
// database host is Neon. For a local or non-Neon Postgres (dev and tests use a
// unix-socket database the WebSocket driver cannot reach), use node-postgres.
const isNeon = /neon\.tech|\.neon\./i.test(connectionString);

let poolInstance: PgPoolType;
let dbInstance: NodePgDatabase<typeof schema>;

if (isNeon) {
  neonConfig.webSocketConstructor = ws as unknown as typeof WebSocket;
  const neonPool = new NeonPool({ connectionString });
  poolInstance = neonPool as unknown as PgPoolType;
  // Both drivers expose the same Drizzle query API over the same schema; the
  // cast keeps a single db type across the app, which uses node-postgres locally.
  dbInstance = drizzleNeon(neonPool, { schema }) as unknown as NodePgDatabase<typeof schema>;
} else {
  poolInstance = new PgPool({ connectionString });
  dbInstance = drizzleNodePg(poolInstance, { schema });
}

export const pool = poolInstance;
export const db = dbInstance;

import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { postgresConfig } from "./config";
import { EditorError, env, logError } from "../inspo/http";
import * as schema from "./schema";

type Database = NodePgDatabase<typeof schema>;

// Reuse the pool across Astro's hot reloads as well as normal requests.
const connections = globalThis as typeof globalThis & {
  portfolioDatabase?: { url: string; pool: Pool; db: Database };
};
export function database(): Database {
  const url = env("DATABASE_URL");
  if (!url)
    throw new EditorError(
      "Collection storage hasn’t been configured yet.",
      503,
    );
  if (connections.portfolioDatabase?.url === url)
    return connections.portfolioDatabase.db;
  const previous = connections.portfolioDatabase;
  if (previous) void previous.pool.end().catch(() => {});
  const pool = new Pool(postgresConfig(url));
  pool.on("error", (error) =>
    logError("An idle database connection was lost", error),
  );
  const db = drizzle(pool, { schema });
  connections.portfolioDatabase = { url, pool, db };
  return db;
}

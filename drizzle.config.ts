import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";
import { postgresConfig } from "./src/server/db/config";

config({ path: [".env.migrations.local", ".env.local", ".env"], quiet: true });
const url = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
const connection = url ? postgresConfig(url) : undefined;
const server = connection && new URL(connection.connectionString!);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  schemaFilter: ["inspo"],
  migrations: { schema: "drizzle", table: "__drizzle_migrations" },
  ...(connection && server
    ? {
        // Given a URL, drizzle-kit ignores `ssl` and connects without TLS.
        dbCredentials: {
          host: server.hostname,
          port: Number(server.port || 5432),
          user: decodeURIComponent(server.username),
          password: decodeURIComponent(server.password),
          database: decodeURIComponent(server.pathname.slice(1)),
          ssl: connection.ssl ?? true,
        },
      }
    : {}),
  strict: true,
  verbose: false,
});

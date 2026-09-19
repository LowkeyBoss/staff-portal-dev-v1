import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// Match the documented local setup without overriding an explicitly supplied URL.
config({ path: [".env.local", ".env"], quiet: true });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required for Drizzle tooling. Set it in the environment or a local .env file.");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  dbCredentials: { url: databaseUrl },
});

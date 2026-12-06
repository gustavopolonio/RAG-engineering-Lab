import { defineConfig } from "drizzle-kit";
import drizzleConfig from "./drizzle.config.ts";
import { readDatabaseEnvironment } from "./src/env.ts";

export default defineConfig({
  ...drizzleConfig,
  dialect: "postgresql",
  dbCredentials: { url: readDatabaseEnvironment().DATABASE_URL },
});

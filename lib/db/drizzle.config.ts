import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { defineConfig } from "drizzle-kit";
import { getDatabaseUrl } from "./src/connection";

const apiEnvFile = fileURLToPath(
  new URL("../../artifacts/api-server/.env", import.meta.url),
);
if (existsSync(apiEnvFile)) {
  loadEnvFile(apiEnvFile);
}

export default defineConfig({
  schema: "./src/schema/index.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: getDatabaseUrl(),
  },
});

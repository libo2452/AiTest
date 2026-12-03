import { config } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// pnpm runs filtered workspace scripts from apps/server, while the project's
// shared .env lives at the monorepo root. Resolve it relative to this file so
// dev mode and the compiled Docker entrypoint behave the same way.
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const envPath = resolve(projectRoot, ".env");
const result = config({ path: envPath });
if (result.error && process.env.NODE_ENV !== "production") {
  console.warn(`[Aether] No root .env found at ${envPath}; using process environment variables.`);
}

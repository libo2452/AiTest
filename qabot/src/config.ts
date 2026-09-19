import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const QABOT_ROOT = path.resolve(here, "..");

function env(name: string, fallback: string): string {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : fallback;
}

export const config = {
  host: env("HOST", "0.0.0.0"),
  port: Number(env("PORT", "8080")),
  dbPath: path.resolve(QABOT_ROOT, env("QABOT_DB", "./data/qabot.db")),
  knowledgeDir: path.resolve(QABOT_ROOT, env("QABOT_KNOWLEDGE", "./knowledge")),
  pluginDir: path.resolve(QABOT_ROOT, env("QABOT_PLUGINS", "./plugins")),
  publicDir: path.resolve(here, "web/public"),
  opencode: {
    baseUrl: env("OPENCODE_BASE_URL", "http://127.0.0.1:4096"),
    username: env("OPENCODE_SERVER_USERNAME", "opencode"),
    password: process.env.OPENCODE_SERVER_PASSWORD ?? "",
    directory: process.env.OPENCODE_DIRECTORY ?? "",
    timeoutMs: Number(env("OPENCODE_TIMEOUT_MS", "120000")),
  },
};

export type AppConfig = typeof config;

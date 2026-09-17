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
  geminiApiKey: process.env.GEMINI_API_KEY ?? "",
  dbPath: path.resolve(QABOT_ROOT, env("QABOT_DB", "./data/qabot.db")),
  knowledgeDir: path.resolve(QABOT_ROOT, env("QABOT_KNOWLEDGE", "./knowledge")),
  pluginDir: path.resolve(QABOT_ROOT, env("QABOT_PLUGINS", "./plugins")),
  publicDir: path.resolve(here, "web/public"),
};

export type AppConfig = typeof config;

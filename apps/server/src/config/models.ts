import { db } from "../storage/database.js";

export interface ModelConfig {
  id: string;
  name: string;
  baseUrl: string;
  apiKeyEnv: string;
  model: string;
}

function configuredModels(): ModelConfig[] {
  const raw = process.env.AI_MODELS_JSON;
  if (raw?.trim()) {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new Error("AI_MODELS_JSON is not valid JSON"); }
    if (!Array.isArray(parsed)) throw new Error("AI_MODELS_JSON must be a JSON array");
    return parsed.map((item, index) => {
      const value = item as Partial<ModelConfig>;
      const config = {
        id: String(value.id ?? "").trim(),
        name: String(value.name ?? value.id ?? "").trim(),
        baseUrl: String(value.baseUrl ?? "").trim(),
        apiKeyEnv: String(value.apiKeyEnv ?? "").trim(),
        model: String(value.model ?? "").trim(),
      };
      if (!config.id || !config.baseUrl || !config.apiKeyEnv || !config.model) {
        throw new Error(`AI_MODELS_JSON item ${index + 1} requires id, baseUrl, apiKeyEnv and model`);
      }
      return config;
    });
  }
  return [{
    id: "default",
    name: process.env.AI_MODEL || "Default model",
    baseUrl: process.env.AI_BASE_URL ?? "",
    apiKeyEnv: "AI_API_KEY",
    model: process.env.AI_MODEL ?? "",
  }];
}

export function listModelConfigs() {
  return configuredModels();
}

export function getActiveModelId(): string {
  const saved = db.prepare("SELECT value FROM app_settings WHERE key='default_model_id'").get() as { value: string } | undefined;
  const models = configuredModels();
  return models.some(model => model.id === saved?.value)
    ? saved!.value
    : (process.env.AI_DEFAULT_MODEL && models.some(model => model.id === process.env.AI_DEFAULT_MODEL)
      ? process.env.AI_DEFAULT_MODEL
      : models[0]?.id ?? "");
}

export function setActiveModelId(modelId: string) {
  if (!configuredModels().some(model => model.id === modelId)) throw new Error("Unknown model id");
  db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('default_model_id',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
    .run(modelId, new Date().toISOString());
}

export function resolveModelConfig(modelId = getActiveModelId()) {
  const config = configuredModels().find(model => model.id === modelId);
  if (!config) throw new Error("No model is configured. Set AI_BASE_URL, AI_API_KEY and AI_MODEL, or configure AI_MODELS_JSON.");
  const apiKey = process.env[config.apiKeyEnv] ?? "";
  if (!config.baseUrl || !apiKey || !config.model) {
    throw new Error(`Model "${config.name}" is missing configuration. Check ${config.apiKeyEnv}, baseUrl and model in the environment.`);
  }
  return { ...config, apiKey };
}

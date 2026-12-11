import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { db, now } from "../storage/database.js";

export type ModelProviderType = "openai-compatible" | "codex";
export interface ModelConfig {
  id: string; name: string; provider: string; providerType: ModelProviderType;
  baseUrl: string; model: string; apiKey: string; codexCommand: string;
}
type StoredModel = Omit<ModelConfig, "apiKey"> & { encryptedApiKey?: string };
const key = () => {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 24) throw new Error("SESSION_SECRET must contain at least 24 characters to protect model API keys");
  return createHash("sha256").update(secret).digest();
};
function encrypt(value: string) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(".");
}
function decrypt(value: string) {
  const [iv, tag, data] = value.split(".");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}
db.exec("CREATE TABLE IF NOT EXISTS model_configs(id TEXT PRIMARY KEY,definition TEXT NOT NULL,updated_at TEXT NOT NULL)");

function normalizeStored(value: StoredModel) {
  return { ...value, providerType: value.providerType ?? "openai-compatible", codexCommand: value.codexCommand || "codex" } as StoredModel;
}
export class ModelRegistry {
  list(): Array<Omit<ModelConfig, "apiKey"> & { apiKeyConfigured: boolean }> {
    return (db.prepare("SELECT id,definition FROM model_configs ORDER BY id").all() as Array<{ id: string; definition: string }>).map(row => {
      const x = normalizeStored(JSON.parse(row.definition) as StoredModel);
      return { id: x.id, name: x.name, provider: x.provider, providerType: x.providerType, baseUrl: x.baseUrl, model: x.model, codexCommand: x.codexCommand, apiKeyConfigured: Boolean(x.encryptedApiKey) };
    });
  }
  get(id: string): ModelConfig | undefined {
    const row = db.prepare("SELECT definition FROM model_configs WHERE id=?").get(id) as { definition: string } | undefined;
    if (!row) return;
    const x = normalizeStored(JSON.parse(row.definition) as StoredModel);
    return { ...x, apiKey: x.encryptedApiKey ? decrypt(x.encryptedApiKey) : "" };
  }
  save(input: { id: string; name: string; provider?: string; providerType?: ModelProviderType; baseUrl?: string; model?: string; apiKey?: string; codexCommand?: string }) {
    const id = input.id.trim(), name = input.name.trim(), providerType = input.providerType ?? "openai-compatible";
    if (!/^[a-z0-9][a-z0-9_-]{1,63}$/i.test(id)) throw new Error("模型 ID 需为 2-64 位字母、数字、下划线或连字符");
    if (!name) throw new Error("模型名称不能为空");
    if (providerType !== "codex" && (!input.model?.trim() || !/^https?:\/\//i.test(input.baseUrl ?? ""))) throw new Error("名称、有效 Base URL 和模型标识不能为空");
    const existing = db.prepare("SELECT definition FROM model_configs WHERE id=?").get(id) as { definition: string } | undefined;
    const old = existing ? normalizeStored(JSON.parse(existing.definition) as StoredModel) : undefined;
    const encryptedApiKey = providerType === "codex" ? undefined : input.apiKey?.trim() ? encrypt(input.apiKey.trim()) : old?.encryptedApiKey;
    if (providerType !== "codex" && !encryptedApiKey) throw new Error("请填写 API Key");
    const value: StoredModel = {
      id, name, provider: input.provider?.trim() || (providerType === "codex" ? "Local Codex CLI" : "OpenAI Compatible"),
      providerType, baseUrl: providerType === "codex" ? "" : (input.baseUrl ?? "").trim(),
      model: providerType === "codex" ? (input.model ?? "").trim() : input.model!.trim(),
      codexCommand: providerType === "codex" ? (input.codexCommand?.trim() || old?.codexCommand || process.env.CODEX_CLI_PATH || "codex") : "codex",
      encryptedApiKey
    };
    db.prepare("INSERT INTO model_configs(id,definition,updated_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET definition=excluded.definition,updated_at=excluded.updated_at").run(id, JSON.stringify(value), now());
    return this.list().find(x => x.id === id)!;
  }
  remove(id: string) {
    if (this.getDefaultId() === id) throw new Error("不能删除默认模型，请先切换默认模型");
    const refs = db.prepare("SELECT definition FROM agent_profiles WHERE deleted=0").all() as Array<{ definition: string }>;
    if (refs.some(row => { try { return JSON.parse(row.definition).modelId === id; } catch { return false; } })) throw new Error("该模型仍被 Agent 引用，请先修改 Agent 使用的模型");
    db.prepare("DELETE FROM model_configs WHERE id=?").run(id);
  }
  getDefaultId() {
    const saved = db.prepare("SELECT value FROM app_settings WHERE key='default_model_id'").get() as { value: string } | undefined;
    const all = this.list(); return all.some(x => x.id === saved?.value) ? saved!.value : all[0]?.id ?? "";
  }
  setDefault(id: string) { if (!this.get(id)) throw new Error("模型不存在"); db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('default_model_id',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(id, now()); }
  resolve(id?: string) { const target = id || this.getDefaultId(); const model = target ? this.get(target) : undefined; if (!model) throw new Error("尚未配置可用模型，请先到「模型管理」添加模型并设置默认模型"); return model; }
}
export const modelRegistry = new ModelRegistry();
export const listModelConfigs = () => modelRegistry.list();
export const getActiveModelId = () => modelRegistry.getDefaultId();
export const setActiveModelId = (id: string) => modelRegistry.setDefault(id);
export const resolveModelConfig = (id?: string) => modelRegistry.resolve(id);

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { db, now } from "../storage/database.js";

export interface EmbeddingConfig {
  provider: string; baseUrl: string; model: string; apiKey: string;
  chunkSize: number; chunkOverlap: number; batchSize: number;
}
type Stored = Omit<EmbeddingConfig, "apiKey"> & { encryptedApiKey: string };
const settingKey = "embedding_config";
const encryptionKey = () => {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 24) throw new Error("SESSION_SECRET must contain at least 24 characters to protect embedding API keys");
  return createHash("sha256").update(secret).digest();
};
const encrypt = (value: string) => {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(".");
};
const decrypt = (value: string) => {
  const [iv, tag, data] = value.split(".");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv!, "base64"));
  decipher.setAuthTag(Buffer.from(tag!, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data!, "base64")), decipher.final()]).toString("utf8");
};
const defaults = (): EmbeddingConfig => ({
  provider: "OpenAI Compatible",
  baseUrl: process.env.EMBEDDING_BASE_URL ?? "",
  model: process.env.EMBEDDING_MODEL ?? "",
  apiKey: process.env.EMBEDDING_API_KEY ?? "",
  chunkSize: 900, chunkOverlap: 120, batchSize: 32,
});
export class EmbeddingConfigRegistry {
  get(): EmbeddingConfig {
    const row = db.prepare("SELECT value FROM app_settings WHERE key=?").get(settingKey) as { value: string } | undefined;
    if (!row) return defaults();
    const stored = JSON.parse(row.value) as Stored;
    return { ...stored, apiKey: stored.encryptedApiKey ? decrypt(stored.encryptedApiKey) : "" };
  }
  save(input: Omit<EmbeddingConfig, "apiKey"> & { apiKey?: string }) {
    const old = this.get();
    const apiKey = input.apiKey?.trim() || old.apiKey;
    if (!input.baseUrl.trim() || !/^https?:\/\//i.test(input.baseUrl)) throw new Error("请输入有效的 Embedding Base URL");
    if (!input.model.trim()) throw new Error("Embedding 模型标识不能为空");
    if (!apiKey) throw new Error("请填写 Embedding API Key");
    if (input.chunkSize < 100 || input.chunkSize > 8000) throw new Error("切块长度必须在 100-8000 之间");
    if (input.chunkOverlap < 0 || input.chunkOverlap >= input.chunkSize) throw new Error("切块重叠长度必须小于切块长度");
    if (input.batchSize < 1 || input.batchSize > 128) throw new Error("Embedding 批量大小必须在 1-128 之间");
    const stored: Stored = { ...input, provider: input.provider.trim() || "OpenAI Compatible", baseUrl: input.baseUrl.replace(/\/$/, ""), model: input.model.trim(), encryptedApiKey: encrypt(apiKey) };
    db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(settingKey, JSON.stringify(stored), now());
    return this.publicConfig();
  }
  publicConfig() {
    const x = this.get();
    return { provider: x.provider, baseUrl: x.baseUrl, model: x.model, apiKeyConfigured: Boolean(x.apiKey), chunkSize: x.chunkSize, chunkOverlap: x.chunkOverlap, batchSize: x.batchSize };
  }
}
export const embeddingConfig = new EmbeddingConfigRegistry();

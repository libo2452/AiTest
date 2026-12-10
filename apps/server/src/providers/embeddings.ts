import { embeddingConfig, type EmbeddingConfig } from "../config/embeddings.js";

export interface EmbeddingProvider { embed(texts: string[]): Promise<number[][]> }
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly config: Pick<EmbeddingConfig, "baseUrl" | "apiKey" | "model">) {}
  async embed(texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    if (!this.config.baseUrl || !this.config.model) throw new Error("Embedding provider is not configured; configure it in 向量化设置");
    const response = await fetch(`${this.config.baseUrl.replace(/\/$/, "")}/embeddings`, {
      method: "POST", headers: { "Content-Type": "application/json", ...(this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {}) },
      body: JSON.stringify({ model: this.config.model, input: texts }),
    });
    if (!response.ok) throw new Error(`Embedding request failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
    const data = await response.json() as { data?: Array<{ embedding: number[]; index: number }> };
    if (!Array.isArray(data.data) || data.data.length !== texts.length) throw new Error("Embedding response count does not match input count");
    const vectors = [...data.data].sort((a,b) => a.index-b.index).map(x => x.embedding);
    const dimension = vectors[0]?.length ?? 0;
    if (!dimension || vectors.some(v => !Array.isArray(v) || v.length !== dimension || v.some(n => !Number.isFinite(n)))) throw new Error("Embedding response contains invalid or inconsistent vectors");
    return vectors;
  }
}
export const getEmbeddingProvider = () => new OpenAIEmbeddingProvider(embeddingConfig.get());
export const embedTexts = async (texts: string[]) => {
  const config = embeddingConfig.get(), provider = new OpenAIEmbeddingProvider(config), result: number[][] = [];
  for (let i = 0; i < texts.length; i += config.batchSize) result.push(...await provider.embed(texts.slice(i, i + config.batchSize)));
  return result;
};

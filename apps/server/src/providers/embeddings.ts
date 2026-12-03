export interface EmbeddingProvider { embed(texts: string[]): Promise<number[][]> }
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly baseUrl: string, private readonly apiKey: string, private readonly model: string) {}
  async embed(texts: string[]): Promise<number[][]> {
    if (!this.baseUrl || !this.model) throw new Error("Embedding provider is not configured");
    const response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/embeddings`, {
      method: "POST", headers: { "Content-Type": "application/json", ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}) },
      body: JSON.stringify({ model: this.model, input: texts }),
    });
    if (!response.ok) throw new Error(`Embedding request failed: ${response.status}`);
    const data = await response.json() as { data: Array<{ embedding: number[]; index: number }> };
    return [...data.data].sort((a,b) => a.index-b.index).map(x => x.embedding);
  }
}

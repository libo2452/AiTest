import { Hono } from "hono";
import { z } from "zod";
import { embeddingConfig } from "../config/embeddings.js";
import { OpenAIEmbeddingProvider } from "../providers/embeddings.js";
export const embeddingRoutes = new Hono();
const schema = z.object({
  provider: z.string().max(100).default("OpenAI Compatible"),
  baseUrl: z.string().url().max(500),
  model: z.string().min(1).max(200),
  apiKey: z.string().max(4000).optional(),
  chunkSize: z.number().int().min(100).max(8000),
  chunkOverlap: z.number().int().min(0).max(7999),
  batchSize: z.number().int().min(1).max(128),
}).refine(x => x.chunkOverlap < x.chunkSize, { message: "chunkOverlap must be smaller than chunkSize" });
embeddingRoutes.get("/embedding-config", c => c.json({ config: embeddingConfig.publicConfig() }));
embeddingRoutes.put("/embedding-config", async c => {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "向量化配置无效", details: parsed.error.flatten() }, 400);
  try { return c.json({ config: embeddingConfig.save(parsed.data) }); }
  catch (e) { return c.json({ error: e instanceof Error ? e.message : "保存失败" }, 400); }
});
embeddingRoutes.post("/embedding-config/test", async c => {
  const started = Date.now();
  try {
    const config = embeddingConfig.get();
    const vectors = await new OpenAIEmbeddingProvider(config).embed(["Aether Agent embedding connection test"]);
    return c.json({ ok: true, model: config.model, dimension: vectors[0]?.length ?? 0, latencyMs: Date.now() - started });
  } catch (e) { return c.json({ ok: false, error: e instanceof Error ? e.message : "Embedding connection failed" }, 502); }
});

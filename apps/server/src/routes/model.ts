import { Hono } from "hono";
import { z } from "zod";
import { OpenAICompatibleProvider } from "../providers/openai-compatible.js";
import { CodexModelProvider } from "../providers/codex-model.js";
import { modelRegistry } from "../config/models.js";
export const modelRoutes = new Hono();
const schema = z.object({
  id: z.string().min(2).max(64), name: z.string().min(1).max(100),
  provider: z.string().max(100).optional(), providerType: z.enum(["openai-compatible", "codex"]).optional(),
  baseUrl: z.string().max(500).optional(), model: z.string().max(200).optional(),
  apiKey: z.string().max(4000).optional(), codexCommand: z.string().max(500).optional()
});
modelRoutes.get("/models", c => c.json({ models: modelRegistry.list(), activeModelId: modelRegistry.getDefaultId() }));
modelRoutes.post("/models", async c => {
  const body = schema.safeParse(await c.req.json().catch(() => null)); if (!body.success) return c.json({ error: "模型配置无效" }, 400);
  try { return c.json({ model: modelRegistry.save(body.data) }, 201); } catch (e) { return c.json({ error: e instanceof Error ? e.message : "模型保存失败" }, 400); }
});
modelRoutes.put("/models/:id", async c => {
  const body = schema.partial().extend({ id: z.string().optional() }).safeParse(await c.req.json().catch(() => null)); if (!body.success) return c.json({ error: "模型配置无效" }, 400);
  try { return c.json({ model: modelRegistry.save({ ...body.data, id: c.req.param("id") } as z.infer<typeof schema>) }); } catch (e) { return c.json({ error: e instanceof Error ? e.message : "模型保存失败" }, 400); }
});
modelRoutes.delete("/models/:id", c => { try { modelRegistry.remove(c.req.param("id")); return c.json({ ok: true }); } catch (e) { return c.json({ error: e instanceof Error ? e.message : "模型删除失败" }, 400); } });
modelRoutes.put("/models/default", async c => {
  const body = await c.req.json().catch(() => ({})) as { modelId?: string }; if (!body.modelId) return c.json({ error: "modelId is required" }, 400);
  try { modelRegistry.setDefault(body.modelId); return c.json({ ok: true, activeModelId: modelRegistry.getDefaultId() }); } catch (e) { return c.json({ error: e instanceof Error ? e.message : "默认模型设置失败" }, 400); }
});
modelRoutes.post("/model/test", async c => {
  const body = await c.req.json().catch(() => ({})) as { modelId?: string }; const started = Date.now();
  try {
    const config = modelRegistry.resolve(body.modelId);
    const provider = config.providerType === "codex" ? new CodexModelProvider(config.codexCommand, config.model || undefined) : new OpenAICompatibleProvider(config.baseUrl, config.apiKey, config.model);
    const response = await provider.chat({ messages: [{ role: "user", content: "Reply with OK." }] });
    const content = response.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) return c.json({ ok: false, error: "模型接口已响应，但没有返回文本内容。" }, 502);
    return c.json({ ok: true, model: config.model || "Codex CLI default", modelId: config.id, providerType: config.providerType, latencyMs: Date.now() - started, message: content.trim().slice(0, 120) });
  } catch (e) { return c.json({ ok: false, error: e instanceof Error ? e.message : "模型连接失败" }, 502); }
});

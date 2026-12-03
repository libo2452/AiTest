import { Hono } from "hono";
import { OpenAICompatibleProvider } from "../providers/openai-compatible.js";
import { getActiveModelId, listModelConfigs, resolveModelConfig, setActiveModelId } from "../config/models.js";

export const modelRoutes = new Hono();

modelRoutes.get("/models", c => {
  try {
    const models = listModelConfigs().map(({ id, name, model, baseUrl }) => ({ id, name, model, baseUrl }));
    return c.json({ models, activeModelId: getActiveModelId() });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "模型配置读取失败" }, 500);
  }
});

modelRoutes.put("/models/default", async c => {
  const body = await c.req.json().catch(() => ({})) as { modelId?: string };
  if (!body.modelId) return c.json({ error: "modelId is required" }, 400);
  try {
    setActiveModelId(body.modelId);
    return c.json({ ok: true, activeModelId: getActiveModelId() });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "默认模型设置失败" }, 400);
  }
});

modelRoutes.post("/model/test", async c => {
  const body = await c.req.json().catch(() => ({})) as { modelId?: string };
  const startedAt = Date.now();
  try {
    const config = resolveModelConfig(body.modelId);
    const provider = new OpenAICompatibleProvider(config.baseUrl, config.apiKey, config.model);
    const response = await provider.chat({ messages: [{ role: "user", content: "Reply with OK." }] });
    const content = response.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      return c.json({ ok: false, error: "模型接口已响应，但没有返回文本内容。" }, 502);
    }
    return c.json({ ok: true, model: config.model, modelId: config.id, latencyMs: Date.now() - startedAt, message: content.trim().slice(0, 120) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "模型连接失败";
    return c.json({ ok: false, error: message }, 502);
  }
});

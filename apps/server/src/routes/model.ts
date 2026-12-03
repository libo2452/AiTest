import { Hono } from "hono";
import { OpenAICompatibleProvider } from "../providers/openai-compatible.js";

export const modelRoutes = new Hono();

modelRoutes.post("/model/test", async c => {
  const baseUrl = process.env.AI_BASE_URL ?? "";
  const apiKey = process.env.AI_API_KEY ?? "";
  const model = process.env.AI_MODEL ?? "";
  const startedAt = Date.now();

  try {
    const provider = new OpenAICompatibleProvider(baseUrl, apiKey, model);
    const response = await provider.chat({
      messages: [{ role: "user", content: "Reply with OK." }],
    });
    const content = response.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      return c.json({ ok: false, error: "模型接口已响应，但没有返回文本内容。" }, 502);
    }
    return c.json({
      ok: true,
      model,
      latencyMs: Date.now() - startedAt,
      message: content.trim().slice(0, 120),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "模型连接失败";
    return c.json({ ok: false, error: message }, 502);
  }
});

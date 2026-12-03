import { Hono } from "hono";
import { z } from "zod";
import { AgentRegistry } from "../core/agent-registry.js";
import { AgentRuntime } from "../core/runtime.js";
import { ToolRegistry } from "../core/tool-registry.js";
import { defaultAgent } from "../agents/default.js";
import { calculatorTool } from "../tools/calculator.js";
import { OpenAICompatibleProvider } from "../providers/openai-compatible.js";

const requestSchema = z.object({
  message: z.string().trim().min(1).max(20_000),
  agentId: z.string().default("assistant"),
});

const agents = new AgentRegistry();
agents.register(defaultAgent);

const tools = new ToolRegistry();
tools.register(calculatorTool);

const model = new OpenAICompatibleProvider(
  process.env.AI_BASE_URL ?? "",
  process.env.AI_API_KEY ?? "",
  process.env.AI_MODEL ?? "",
);
const runtime = new AgentRuntime(model, tools);

export const chatRoutes = new Hono();

chatRoutes.post("/chat", async (c) => {
  const body = requestSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Invalid request", details: body.error.flatten() }, 400);

  try {
    const agent = agents.get(body.data.agentId);
    const result = await runtime.run(agent, body.data.message);
    return c.json({ agentId: agent.id, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Agent execution failed";
    const status = message.includes("not found") ? 404 : 502;
    return c.json({ error: message }, status);
  }
});

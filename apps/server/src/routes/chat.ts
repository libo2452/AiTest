import { Hono } from "hono";
import { z } from "zod";
import { AgentRegistry } from "../core/agent-registry.js";
import { AgentRuntime } from "../core/runtime.js";
import { ToolRegistry } from "../core/tool-registry.js";
import { defaultAgent } from "../agents/default.js";
import { calculatorTool } from "../tools/calculator.js";
import { OpenAICompatibleProvider } from "../providers/openai-compatible.js";
import { events, messages, runs, sessions } from "../storage/repositories.js";

const requestSchema = z.object({ message: z.string().trim().min(1).max(20_000), agentId: z.string().default("assistant"), sessionId: z.string().optional() });
const agents = new AgentRegistry(); agents.register(defaultAgent);
const tools = new ToolRegistry(); tools.register(calculatorTool);
const model = new OpenAICompatibleProvider(process.env.AI_BASE_URL ?? "", process.env.AI_API_KEY ?? "", process.env.AI_MODEL ?? "");
const runtime = new AgentRuntime(model, tools);
export const chatRoutes = new Hono();
chatRoutes.post("/chat", async (c) => {
  const body = requestSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Invalid request", details: body.error.flatten() }, 400);
  let session = body.data.sessionId ? sessions.get(body.data.sessionId) : undefined;
  if (body.data.sessionId && !session) return c.json({ error: "Session not found" }, 404);
  session ??= sessions.create({ agentId: body.data.agentId, title: body.data.message.slice(0, 48) });
  const agent = agents.get(body.data.agentId);
  messages.add(String(session.id), "user", body.data.message);
  const run = runs.start(String(session.id), agent.id);
  events.add("run.started", { agentId: agent.id }, String(session.id), run.id);
  try {
    const result = await runtime.run(agent, body.data.message);
    messages.add(String(session.id), "assistant", result.content, { runId: run.id, steps: result.steps, toolCalls: result.toolCalls });
    runs.finish(run.id, result);
    events.add("run.completed", result, String(session.id), run.id);
    return c.json({ sessionId: session.id, agentId: agent.id, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Agent execution failed";
    runs.fail(run.id, message); events.add("run.failed", { error: message }, String(session.id), run.id);
    return c.json({ sessionId: session.id, error: message }, 502);
  }
});

import { Hono } from "hono";
import { z } from "zod";
import type { ChatMessage } from "../core/types.js";
import { retrieveContext } from "../core/retrieval.js";
import { AgentRegistry } from "../core/agent-registry.js";
import { AgentRuntime } from "../core/runtime.js";
import { ToolRegistry } from "../core/tool-registry.js";
import { defaultAgent } from "../agents/default.js";
import { calculatorTool } from "../tools/calculator.js";
import { ConfigurableModelProvider } from "../providers/configurable-model.js";
import { events, messages, runs, sessions } from "../storage/repositories.js";
import { currentUserId } from "../middleware/auth.js";
const schema = z.object({ message: z.string().trim().min(1).max(20000), agentId: z.string().default("assistant"), sessionId: z.string().optional() });
const agents = new AgentRegistry(); agents.register(defaultAgent);
const tools = new ToolRegistry(); tools.register(calculatorTool);
const runtime = new AgentRuntime(new ConfigurableModelProvider(), tools);
export const chatRoutes = new Hono();
chatRoutes.post("/chat", async c => {
 const parsed = schema.safeParse(await c.req.json().catch(() => null)); if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
 const userId = currentUserId(c); let session = parsed.data.sessionId ? sessions.get(parsed.data.sessionId) : undefined;
 if (parsed.data.sessionId && (!session || session.user_id !== userId)) return c.json({ error: "Session not found" }, 404);
 session ??= sessions.create({ userId, agentId: parsed.data.agentId, title: parsed.data.message.slice(0, 48) });
 const history = messages.list(String(session.id)).map((row: any) => ({ role: row.role as ChatMessage["role"], content: String(row.content) }));
 const agent = agents.get(parsed.data.agentId); messages.add(String(session.id), "user", parsed.data.message);
 const run = runs.start(String(session.id), agent.id); events.add("run.started", { agentId: agent.id }, String(session.id), run.id);
 try { let context = ""; try { context = await retrieveContext(userId, parsed.data.message); } catch (error) { console.warn("Context retrieval unavailable:", error); }
 const result = await runtime.run(agent, parsed.data.message, history, context, event => events.add(event.type, event, String(session.id), run.id)); messages.add(String(session.id), "assistant", result.content, { runId: run.id });
 runs.finish(run.id, result); events.add("run.completed", result, String(session.id), run.id); return c.json({ sessionId: session.id, agentId: agent.id, ...result });
 } catch (error) { const message = error instanceof Error ? error.message : "Agent execution failed"; runs.fail(run.id, message); events.add("run.failed", { error: message }, String(session.id), run.id); return c.json({ sessionId: session.id, error: message }, 502); }
});
chatRoutes.post("/chat/stream", async c => {
 const parsed = schema.safeParse(await c.req.json().catch(() => null)); if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
 const userId = currentUserId(c); let session = parsed.data.sessionId ? sessions.get(parsed.data.sessionId) : undefined;
 if (parsed.data.sessionId && (!session || session.user_id !== userId)) return c.json({ error: "Session not found" }, 404);
 session ??= sessions.create({ userId, agentId: parsed.data.agentId, title: parsed.data.message.slice(0, 48) });
 const sessionId = String(session.id); const history = messages.list(sessionId).map((row: any) => ({ role: row.role as ChatMessage["role"], content: String(row.content) }));
 const agent = agents.get(parsed.data.agentId); messages.add(sessionId, "user", parsed.data.message);
 const run = runs.start(sessionId, agent.id); events.add("run.started", { agentId: agent.id }, sessionId, run.id);
 const aborter = new AbortController(); const abort = () => aborter.abort(); c.req.raw.signal.addEventListener("abort", abort, { once: true });
 const encoder = new TextEncoder();
 const body = new ReadableStream<Uint8Array>({ start(controller) {
  const send = (value: unknown) => { if (!aborter.signal.aborted) controller.enqueue(encoder.encode("data: " + JSON.stringify(value) + "\n\n")); };
  void (async () => { send({ type: "session", sessionId, agentId: agent.id, runId: run.id });
   try { let context = ""; try { context = await retrieveContext(userId, parsed.data.message); } catch (error) { console.warn("Context retrieval unavailable:", error); }
    const result = await runtime.runStream(agent, parsed.data.message, history, context, aborter.signal, content => send({ type: "delta", content }), event => { events.add(event.type, event, sessionId, run.id); send({ type: "run.event", event }); });
    messages.add(sessionId, "assistant", result.content, { runId: run.id }); runs.finish(run.id, result); events.add("run.completed", result, sessionId, run.id); send({ type: "done", result });
   } catch (error) { if (aborter.signal.aborted || (error instanceof Error && error.name === "AbortError")) { runs.fail(run.id, "Generation cancelled"); events.add("run.cancelled", {}, sessionId, run.id); }
    else { const message = error instanceof Error ? error.message : "Agent execution failed"; runs.fail(run.id, message); events.add("run.failed", { error: message }, sessionId, run.id); send({ type: "error", error: message }); }
   } finally { c.req.raw.signal.removeEventListener("abort", abort); try { controller.close(); } catch {} }
  })();
 }, cancel() { aborter.abort(); } });
 return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
});
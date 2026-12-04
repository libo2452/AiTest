import { Hono } from "hono";
import { z } from "zod";
import { fileURLToPath } from "node:url";
import type { ChatMessage, AgentDefinition, RunResult } from "../core/types.js";
import { retrieveContext } from "../core/retrieval.js";
import { AgentRuntime, type RuntimeEvent } from "../core/runtime.js";
import { ToolRegistry } from "../core/tool-registry.js";
import { defaultAgent } from "../agents/default.js";
import { agentProfileRegistry } from "../agents/profile-registry.js";
import { serviceRegistry } from "../context/service-registry.js";
import { ContextBuilder } from "../context/context-builder.js";
import { mcpBindingRegistry } from "../mcp/bindings.js";
import { calculatorTool } from "../tools/calculator.js";
import { ConfigurableModelProvider } from "../providers/configurable-model.js";
import { events, messages, runs, sessions } from "../storage/repositories.js";
import { currentUserId } from "../middleware/auth.js";
import { normalizeMessage } from "../intent/normalizer.js";
import { intentClassifier as classifier, type IntentClassifier } from "../intent/classifier.js";
import { intentRuleStore } from "../intent/rule-store.js";
import { IntentRouter } from "../intent/router.js";
import { PluginRegistry } from "../plugins/registry.js";
import { SkillLoader } from "../plugins/skill-loader.js";
import { WorkflowEngine } from "../workflows/engine.js";
import { WorkflowRegistry } from "../workflows/registry.js";
import { getMcpManager } from "./mcp.js";
import { registerMcpPlugins } from "../plugins/mcp-plugin-bridge.js";
import { createMemory } from "./memory.js";
import { CodexCliAdapter } from "../agents/codex-adapter.js";
import { loadMcpServerConfigs } from "../mcp/config.js";
const schema = z.object({ message: z.string().trim().min(1).max(20000), agentId: z.string().default("assistant"), sessionId: z.string().optional(), modelId: z.string().min(2).max(64).optional() });
const tools = new ToolRegistry(); tools.register(calculatorTool);
const runtime = new AgentRuntime(new ConfigurableModelProvider(), tools);
const intentRouter = new IntentRouter(), workflowEngine = new WorkflowEngine(), workflowRegistry = new WorkflowRegistry();
const skillLoader = new SkillLoader(fileURLToPath(new URL("../../../../skills/", import.meta.url)));
const workflowDirectory = fileURLToPath(new URL("../workflows/definitions/", import.meta.url));
const profileRegistry = agentProfileRegistry;
let workflowLoad: Promise<void> | undefined, runtimeConfigLoad: Promise<void> | undefined;
async function ensureWorkflows() { workflowLoad ??= workflowRegistry.loadYamlDirectory(workflowDirectory); await workflowLoad; }
async function ensureRuntimeConfig() {
 runtimeConfigLoad ??= Promise.all([profileRegistry.load(fileURLToPath(new URL("../../../../config/agents/profiles.yaml", import.meta.url))), serviceRegistry.load(fileURLToPath(new URL("../../../../config/context/services.yaml", import.meta.url))), mcpBindingRegistry.load(fileURLToPath(new URL("../../../../config/mcp/bindings.yaml", import.meta.url)))]).then(() => undefined);
 await runtimeConfigLoad;
}
interface RoutedExecution { result: RunResult; intent: ReturnType<IntentClassifier["classify"]>; workflowId?: string; workflowStatus?: string; }
async function executeRoutedMessage(input: { userId: string; message: string; history: ChatMessage[]; sessionId?: string; onRuntimeEvent?: (event: RuntimeEvent) => void; onWorkflowEvent?: (event: object) => void; signal?: AbortSignal; onDelta?: (content: string) => void; modelId?: string; }): Promise<RoutedExecution> {
 let retrieval = "";
 const explicitMemory = input.message.match(/^(?:请)?(?:帮我)?记住[：:，,\s]*(.+)$/s);
 if (explicitMemory?.[1]?.trim()) {
  const saved = await createMemory({ userId: input.userId, content: explicitMemory[1].trim(), category: "general", sourceSessionId: input.sessionId });
  retrieval = saved.indexed ? "The user explicitly asked to remember this information. It has been saved as a long-term memory." : "The user explicitly asked to remember this information. It has been saved in SQLite; vector indexing is currently unavailable.";
 }
 try { retrieval += await retrieveContext(input.userId, input.message); } catch (error) { console.warn("Context retrieval unavailable:", error); }
 intentRuleStore.load(); intentRuleStore.apply();
 const intent = classifier.classify(normalizeMessage({ text: input.message, channel: "web", sourceType: "chat" }));
 await ensureRuntimeConfig();
 const profile = profileRegistry.findByIntent(intent.intent);
 const decision = intentRouter.route(intent, profile);
 input.onWorkflowEvent?.({ type: "intent.classified", intent, decision, profileId: profile?.id });
 if (!decision.workflowId) {
  if (intent.missingFields.length) retrieval += "\n\nRequired information is missing. Ask the user for: " + intent.missingFields.join(", ") + ". Do not invent it.";
  const selectedRuntime = new AgentRuntime(new ConfigurableModelProvider(input.modelId), tools);\n  const result = input.signal && input.onDelta ? await selectedRuntime.runStream(defaultAgent, input.message, input.history, retrieval, input.signal, input.onDelta, input.onRuntimeEvent) : await selectedRuntime.run(defaultAgent, input.message, input.history, retrieval, input.onRuntimeEvent);
  return { result, intent };
 }
 await ensureWorkflows();
 const definition = workflowRegistry.get(decision.workflowId);
 const environment = intent.context.environment ?? (intent.intent === "prod_incident" ? "production" : definition.context?.environment as "test" | "staging" | undefined);
 const incidentContext = profile ? new ContextBuilder(serviceRegistry, mcpBindingRegistry).build(intent, profile, input.message, environment) : undefined;
 const profileSkills = profile ? await Promise.all(profile.skillIds.map(skillId => skillLoader.load(skillId))) : [];
 const grantedBySkills = [...new Set(profileSkills.flatMap(skill => skill.capabilities ?? []))];
 const capabilityCeiling = profile?.allowedCapabilities ?? [];
 const authorizedCapabilities = grantedBySkills.filter(capability => capabilityCeiling.includes(capability));
 input.onWorkflowEvent?.({ type: "agent.profile.loaded", profileId: profile?.id, skillIds: profile?.skillIds ?? [], authorizedCapabilities, capabilityCeiling, channel: profile?.channel?.type ?? "model" });
 const pluginRegistry = new PluginRegistry();
 const mcpManager = await getMcpManager();
 await mcpManager.connectEnabled();
 const registeredMcpTools = registerMcpPlugins(pluginRegistry, mcpManager);
 input.onWorkflowEvent?.({ type: "mcp.tools.registered", count: registeredMcpTools });
 const execution = await workflowEngine.execute(definition, input.message, {
  plugins: pluginRegistry, skills: skillLoader, context: { environment, mode: decision.mode, authorizedCapabilities, capabilityCeiling }, signal: input.signal,
  onEvent: event => input.onWorkflowEvent?.(event),
  async agentExecutor(agentId, values) {
   const workflowContext = retrieval + "\n\nIncident context (JSON):\n" + JSON.stringify(incidentContext ?? {}, null, 2) + "\n\nWorkflow execution context (JSON; report unavailable tools honestly):\n" + JSON.stringify(values, null, 2);
   if (profile?.channel?.type === "codex") {
    const configs = await loadMcpServerConfigs();
    const codex = new CodexCliAdapter(skillLoader, configs, mcpManager);
    const codexResult = await codex.execute({
     prompt: [defaultAgent.systemPrompt, profile.systemPrompt, profile.environmentPolicy, workflowContext, "Conversation history:\n" + input.history.map(message => message.role.toUpperCase() + ": " + message.content).join("\n"), "Current user task:\n" + input.message].filter(Boolean).join("\n\n"),
     skills: profile.skillIds, authorizedCapabilities, environment: environment === "production" || environment === "staging" || environment === "test" ? environment : undefined,
     signal: input.signal, onDelta: input.onDelta
    });
    return { content: codexResult.content, steps: codexResult.events, toolCalls: 0 };
   }
   const agent: AgentDefinition = { ...defaultAgent, id: agentId, name: profile?.name ?? agentId, systemPrompt: [defaultAgent.systemPrompt, profile?.systemPrompt, profile?.environmentPolicy].filter(Boolean).join("\n\n") };
   const selectedRuntime = new AgentRuntime(new ConfigurableModelProvider(profile?.modelId ?? input.modelId), tools);
   return input.signal && input.onDelta ? selectedRuntime.runStream(agent, input.message, input.history, workflowContext, input.signal, input.onDelta, input.onRuntimeEvent) : selectedRuntime.run(agent, input.message, input.history, workflowContext, input.onRuntimeEvent);
  }
 });
 const result = execution.finalOutput as RunResult | undefined;
 if (!result) throw new Error("Workflow did not produce a final agent response: " + execution.status);
 input.onWorkflowEvent?.({ type: "workflow.completed", workflowId: definition.id, status: execution.status, steps: execution.steps });
 return { result, intent, workflowId: definition.id, workflowStatus: execution.status };
}
export const chatRoutes = new Hono();
chatRoutes.post("/chat", async c => {
 const parsed = schema.safeParse(await c.req.json().catch(() => null)); if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
 const userId = currentUserId(c); let session = parsed.data.sessionId ? sessions.get(parsed.data.sessionId) : undefined;
 if (parsed.data.sessionId && (!session || session.user_id !== userId)) return c.json({ error: "Session not found" }, 404);
 session ??= sessions.create({ userId, agentId: parsed.data.agentId, title: parsed.data.message.slice(0, 48) });
 const sessionId = String(session.id), history = messages.list(sessionId).map((row: any) => ({ role: row.role as ChatMessage["role"], content: String(row.content) }));
 messages.add(sessionId, "user", parsed.data.message); const run = runs.start(sessionId, defaultAgent.id); events.add("run.started", { agentId: defaultAgent.id }, sessionId, run.id);
 try {
  const execution = await executeRoutedMessage({ userId, message: parsed.data.message, history, sessionId, modelId: parsed.data.modelId, onRuntimeEvent: event => events.add(event.type, event, sessionId, run.id), onWorkflowEvent: event => events.add(String((event as { type?: string }).type ?? "workflow.event"), event, sessionId, run.id) });
  const result = execution.result; messages.add(sessionId, "assistant", result.content, { runId: run.id, intent: execution.intent.intent, workflowId: execution.workflowId });
  runs.finish(run.id, result); events.add("run.completed", result, sessionId, run.id);
  return c.json({ sessionId, agentId: defaultAgent.id, ...result, routing: { intent: execution.intent, workflowId: execution.workflowId, workflowStatus: execution.workflowStatus } });
 } catch (error) { const message = error instanceof Error ? error.message : "Agent execution failed"; runs.fail(run.id, message); events.add("run.failed", { error: message }, sessionId, run.id); return c.json({ sessionId, error: message }, 502); }
});
chatRoutes.post("/chat/stream", async c => {
 const parsed = schema.safeParse(await c.req.json().catch(() => null)); if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
 const userId = currentUserId(c); let session = parsed.data.sessionId ? sessions.get(parsed.data.sessionId) : undefined;
 if (parsed.data.sessionId && (!session || session.user_id !== userId)) return c.json({ error: "Session not found" }, 404);
 session ??= sessions.create({ userId, agentId: parsed.data.agentId, title: parsed.data.message.slice(0, 48) });
 const sessionId = String(session.id), history = messages.list(sessionId).map((row: any) => ({ role: row.role as ChatMessage["role"], content: String(row.content) }));
 messages.add(sessionId, "user", parsed.data.message); const run = runs.start(sessionId, defaultAgent.id); events.add("run.started", { agentId: defaultAgent.id }, sessionId, run.id);
 const aborter = new AbortController(), abort = () => aborter.abort(); c.req.raw.signal.addEventListener("abort", abort, { once: true }); const encoder = new TextEncoder();
 const body = new ReadableStream<Uint8Array>({ start(controller) {
  const send = (value: unknown) => { if (!aborter.signal.aborted) controller.enqueue(encoder.encode("data: " + JSON.stringify(value) + "\n\n")); };
  void (async () => { send({ type: "session", sessionId, agentId: defaultAgent.id, runId: run.id });
   try {
    const execution = await executeRoutedMessage({ userId, message: parsed.data.message, history, sessionId, modelId: parsed.data.modelId, signal: aborter.signal, onDelta: content => send({ type: "delta", content }), onRuntimeEvent: event => { events.add(event.type, event, sessionId, run.id); send({ type: "run.event", event }); }, onWorkflowEvent: event => { events.add(String((event as { type?: string }).type ?? "workflow.event"), event, sessionId, run.id); send({ type: "run.event", event }); } });
    const result = execution.result; messages.add(sessionId, "assistant", result.content, { runId: run.id, intent: execution.intent.intent, workflowId: execution.workflowId });
    runs.finish(run.id, result); events.add("run.completed", result, sessionId, run.id); send({ type: "done", result, routing: { intent: execution.intent, workflowId: execution.workflowId, workflowStatus: execution.workflowStatus } });
   } catch (error) {
    if (aborter.signal.aborted || (error instanceof Error && error.name === "AbortError")) { runs.fail(run.id, "Generation cancelled"); events.add("run.cancelled", {}, sessionId, run.id); }
    else { const message = error instanceof Error ? error.message : "Agent execution failed"; runs.fail(run.id, message); events.add("run.failed", { error: message }, sessionId, run.id); send({ type: "error", error: message }); }
   } finally { c.req.raw.signal.removeEventListener("abort", abort); try { controller.close(); } catch {} }
  })();
 }, cancel() { aborter.abort(); } });
 return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
});

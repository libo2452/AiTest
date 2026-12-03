import test from "node:test";
import assert from "node:assert/strict";
import { WorkflowEngine } from "./engine.js";
import { PluginRegistry } from "../plugins/registry.js";
const definition = { id: "demo", name: "Demo", trigger: { intents: ["test_incident" as const] }, steps: [
 { id: "query", type: "plugin" as const, capability: "log.search", onError: "continue" as const },
 { id: "guide", type: "skill" as const, skill: "incident/test-incident" },
 { id: "report", type: "agent" as const, agent: "test-incident" }
] };
test("executes plugin, skill and agent steps and passes accumulated outputs", async () => {
 const plugins = new PluginRegistry();
 plugins.register({ id: "logs", name: "Logs", version: "1", description: "stub", type: "code", capabilities: ["log.search"], async execute() { return [{ message: "timeout" }]; } });
 const skills = { async load(id: string) { return { id, content: "diagnosis guide" }; } } as any;
 let agentValues: Record<string, unknown> | undefined;
 const result = await new WorkflowEngine().execute(definition, "test error", { plugins, skills, context: { environment: "test", mode: "automatic" }, async agentExecutor(_id, values) { agentValues = values; return "report"; } });
 assert.equal(result.status, "completed"); assert.equal(result.finalOutput, "report"); assert.equal((agentValues?.outputs as Record<string, any>).guide.content, "diagnosis guide");
});
test("continues after unavailable read capability only when workflow allows it", async () => {
 const result = await new WorkflowEngine().execute(definition, "test error", { plugins: new PluginRegistry(), skills: { async load(id: string) { return { id, content: "guide" }; } } as any, context: { environment: "test", mode: "automatic" }, async agentExecutor() { return "report"; } });
 assert.equal(result.status, "partial"); assert.equal(result.steps[0].status, "failed"); assert.equal(result.finalOutput, "report");
});

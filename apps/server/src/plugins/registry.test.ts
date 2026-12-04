import test from "node:test";
import assert from "node:assert/strict";
import { PluginRegistry } from "./registry.js";
test("registers and resolves plugin capabilities", async () => {
 const registry = new PluginRegistry();
 registry.register({ id: "local-logs", name: "Local logs", version: "1", description: "test", type: "code", capabilities: ["log.search"], async execute(input) { return input; } });
 assert.deepEqual(await registry.execute("log.search", { q: "timeout" }, { environment: "test", mode: "automatic" }), { q: "timeout" });
});
test("prevents production execution outside read-only mode", async () => {
 const registry = new PluginRegistry();
 registry.register({ id: "config", name: "Config", version: "1", description: "test", type: "code", capabilities: ["config.query"], async execute() { return "ok"; } });
 await assert.rejects(() => registry.execute("config.query", {}, { environment: "production", mode: "automatic" }), /read-only/);
});
test("routes duplicate capabilities to the MCP server selected for the service", async () => {
 const registry = new PluginRegistry();
 const calls: string[] = [];
 for (const serverId of ["logs-test", "logs-prod"]) registry.register({
  id: serverId, name: serverId, version: "1", description: "test", type: "mcp", capabilities: ["log.search"], route: { serverId },
  async execute() { calls.push(serverId); return serverId; }
 });
 const result = await registry.execute("log.search", {}, { environment: "production", mode: "read_only", mcpRouting: [{ provider: "loki", server: "logs-prod", capability: "log.search" }] });
 assert.equal(result, "logs-prod");
 assert.deepEqual(calls, ["logs-prod"]);
});
test("does not fall back to another MCP server when the configured route is unavailable", async () => {
 const registry = new PluginRegistry();
 registry.register({ id: "logs-other", name: "Other", version: "1", description: "test", type: "mcp", capabilities: ["log.search"], route: { serverId: "logs-other" }, async execute() { return "wrong"; } });
 await assert.rejects(() => registry.execute("log.search", {}, { environment: "production", mode: "read_only", mcpRouting: [{ provider: "loki", server: "logs-prod", capability: "log.search" }] }), /Configured MCP route is unavailable/);
});
test("requires explicit service routing when multiple MCP providers exist", async () => {
 const registry = new PluginRegistry();
 for (const serverId of ["a", "b"]) registry.register({ id: serverId, name: serverId, version: "1", description: "test", type: "mcp", capabilities: ["trace.query"], route: { serverId }, async execute() { return serverId; } });
 await assert.rejects(() => registry.execute("trace.query", {}, { environment: "test", mode: "automatic" }), /service routing context is required/);
});

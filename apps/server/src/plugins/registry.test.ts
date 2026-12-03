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

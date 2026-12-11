import test from "node:test";
import assert from "node:assert/strict";
import { buildCodexToml } from "./codex-adapter.js";
import type { McpConnectionManager } from "../mcp/connection-manager.js";
import type { McpServerConfig } from "../mcp/types.js";

const configs: McpServerConfig[] = [{
  id: "logs", name: "Logs", enabled: true, transport: "streamable-http", url: "https://logs.example.com/mcp",
  capabilities: { "log.search": "search_logs", "log.admin": "admin_logs" },
  productionReadOnlyTools: ["search_logs"]
}];
const manager = {
  listTools: () => [
    { name: "search_logs", capability: "log.search" },
    { name: "admin_logs", capability: "log.admin" }
  ]
} as unknown as McpConnectionManager;

test("Codex MCP config exposes only tools granted by loaded Skills", () => {
  const toml = buildCodexToml(configs, manager, ["log.search"], "test");
  assert.match(toml, /enabled_tools = \["search_logs"\]/);
  assert.doesNotMatch(toml, /admin_logs/);
});

test("production Codex MCP config additionally enforces read-only tool allowlist", () => {
  const toml = buildCodexToml(configs, manager, ["log.search", "log.admin"], "production");
  assert.match(toml, /enabled_tools = \["search_logs"\]/);
  assert.doesNotMatch(toml, /admin_logs/);
});

test("Codex receives no MCP tools when no Skill capability was granted", () => {
  assert.equal(buildCodexToml(configs, manager, [], "test"), "");
});

test("Codex MCP config follows the explicit service binding instead of exposing another server", () => {
  const routing = [{ provider: "loki", server: "production-logs", capability: "log.search" }];
  assert.equal(buildCodexToml(configs, manager, ["log.search"], "production", routing), "");
});

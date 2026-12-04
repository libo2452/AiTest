import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { McpBindingRegistry } from "./bindings.js";
test("resolves provider to different MCP servers by environment", async () => {
 const directory = await mkdtemp(join(tmpdir(), "aether-mcp-bindings-"));
 try {
  const file = join(directory, "bindings.yaml");
  await writeFile(file, "bindings:\n  - provider: loki\n    server: logs-prod\n    environments: [production]\n    capabilities: [log.search]\n  - provider: loki\n    server: logs-test\n    environments: [test, staging]\n    capabilities: [log.search]\n  - provider: tempo\n    server: traces-prod\n    capabilities: [trace.query]\n");
  const registry = new McpBindingRegistry(); await registry.load(file);
  assert.deepEqual(registry.resolve({ logService: "loki", traceService: "tempo" }, "production"), [
   { provider: "loki", server: "logs-prod", capability: "log.search" },
   { provider: "tempo", server: "traces-prod", capability: "trace.query" }
  ]);
  assert.deepEqual(registry.resolve({ logService: "loki" }, "test"), [{ provider: "loki", server: "logs-test", capability: "log.search" }]);
  assert.deepEqual(registry.resolve({ logService: "loki" }, "unknown"), []);
 } finally { await rm(directory, { recursive: true, force: true }); }
});
test("rejects overlapping provider-capability environment bindings", async () => {
 const directory = await mkdtemp(join(tmpdir(), "aether-mcp-bindings-"));
 try {
  const file = join(directory, "bindings.yaml");
  await writeFile(file, "bindings:\n  - provider: loki\n    server: logs-a\n    capabilities: [log.search]\n  - provider: loki\n    server: logs-b\n    environments: [production]\n    capabilities: [log.search]\n");
  await assert.rejects(() => new McpBindingRegistry().load(file), /Duplicate MCP binding/);
 } finally { await rm(directory, { recursive: true, force: true }); }
});

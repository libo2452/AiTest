import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { McpBindingRegistry } from "./bindings.js";

test("resolves service observability providers to explicit MCP servers and capabilities", async () => {
  const directory = await mkdtemp(join(tmpdir(), "aether-mcp-bindings-"));
  try {
    const file = join(directory, "bindings.yaml");
    await writeFile(file, "bindings:\n  - provider: loki\n    server: logs-prod\n    capabilities: [log.search, log.record]\n  - provider: tempo\n    server: traces-prod\n    capabilities: [trace.query]\n");
    const registry = new McpBindingRegistry();
    await registry.load(file);
    assert.deepEqual(registry.resolve({ logService: "loki", traceService: "tempo" }), [
      { provider: "loki", server: "logs-prod", capability: "log.search" },
      { provider: "loki", server: "logs-prod", capability: "log.record" },
      { provider: "tempo", server: "traces-prod", capability: "trace.query" }
    ]);
    assert.deepEqual(registry.resolve({ metricsService: "prometheus" }), []);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("rejects ambiguous duplicate provider-capability bindings", async () => {
  const directory = await mkdtemp(join(tmpdir(), "aether-mcp-bindings-"));
  try {
    const file = join(directory, "bindings.yaml");
    await writeFile(file, "bindings:\n  - provider: loki\n    server: logs-a\n    capabilities: [log.search]\n  - provider: loki\n    server: logs-b\n    capabilities: [log.search]\n");
    await assert.rejects(() => new McpBindingRegistry().load(file), /Duplicate MCP binding/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

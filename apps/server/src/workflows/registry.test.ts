import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WorkflowRegistry } from "./registry.js";
test("loads and validates YAML workflow definitions", async () => {
 const dir = await mkdtemp(join(tmpdir(), "aether-workflow-"));
 try {
  await writeFile(join(dir, "demo.yaml"), "id: demo\nname: Demo\ntrigger:\n  intents:\n    - test_incident\nsteps:\n  - id: logs\n    type: plugin\n    capability: log.search\n  - id: summary\n    type: agent\n    agent: assistant\n");
  const registry = new WorkflowRegistry();
  await registry.loadYamlDirectory(dir);
  assert.equal(registry.findByIntent("test_incident")?.id, "demo");
 } finally { await rm(dir, { recursive: true, force: true }); }
});

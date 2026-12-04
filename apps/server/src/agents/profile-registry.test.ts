import test from "node:test";
import assert from "node:assert/strict";
import { AgentProfileRegistry } from "./profile-registry.js";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

test("loads production and test profiles from the project YAML", async () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
  const registry = new AgentProfileRegistry();
  await registry.load(resolve(root, "config/agents/profiles.yaml"));
  assert.equal(registry.findByIntent("prod_incident")?.mode, "read_only");
  assert.deepEqual(registry.findByIntent("prod_incident")?.requiredContext, ["traceId"]);
  assert.equal(registry.findByIntent("test_incident")?.mode, "automatic");
});

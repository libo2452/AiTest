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

test("accepts per-agent model overrides", () => {
  const registry = new AgentProfileRegistry();
  const profile = registry.save({
    id: "model-config-test", name: "Model Config Test", intents: ["model_config_test"], mode: "automatic",
    requiredContext: [], skillIds: [], allowedCapabilities: [], systemPrompt: "", environmentPolicy: "",
    model: { baseUrl: "https://api.example.com/v1", model: "example-chat", apiKeyEnv: "AETHER_TEST_MODEL_KEY" }
  });
  assert.equal(profile.model?.model, "example-chat");
  registry.remove("model-config-test");
});

test("rejects unsafe API key environment variable names", () => {
  const registry = new AgentProfileRegistry();
  assert.throws(() => registry.save({
    id: "bad-model-config", name: "Bad Model Config", intents: ["bad_model_config"], mode: "automatic",
    model: { baseUrl: "https://api.example.com/v1", model: "example-chat", apiKeyEnv: "API_KEY; process.env.X" }
  }));
});

test("supports Codex channel without a model API key and rejects mixed configuration", () => {
  const registry = new AgentProfileRegistry();
  const profile = registry.save({
    id: "codex-channel-test", name: "Codex Channel Test", intents: ["codex_channel_test"], mode: "read_only",
    channel: { type: "codex" }, requiredContext: [], skillIds: ["logging/log-analysis"], allowedCapabilities: ["log.search"]
  });
  assert.equal(profile.channel.type, "codex");
  assert.equal(profile.model, undefined);
  registry.remove("codex-channel-test");
  assert.throws(() => registry.save({
    id: "codex-model-mix", name: "Codex Model Mix", intents: ["codex_model_mix"], mode: "read_only",
    channel: { type: "codex" }, model: { baseUrl: "https://api.example.com/v1", model: "test", apiKeyEnv: "TEST_KEY" }
  }));
});

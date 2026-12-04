import test from "node:test";
import assert from "node:assert/strict";
import { IntentRouter } from "./router.js";
import type { IntentResult } from "./types.js";

const base: IntentResult = { intent: "prod_incident", confidence: 0.9, source: { channel: "web", type: "chat" }, context: { environment: "production" }, entities: {}, missingFields: [], suggestedAgent: "production-incident", requiredCapabilities: [] };
test("profile requirements force human confirmation when trace id is missing", () => {
  const decision = new IntentRouter().route(base, { id: "production-incident", name: "Production", intents: ["prod_incident"], mode: "read_only", channel: { type: "model" }, requiredContext: ["traceId"], skillIds: [], allowedCapabilities: [], systemPrompt: "", environmentPolicy: "" });
  assert.equal(decision.mode, "human_confirmation");
  assert.match(decision.reason, /traceId/);
});
test("profile controls workflow and mode after required context is present", () => {
  const decision = new IntentRouter().route({ ...base, context: { environment: "production", traceId: "abcdef0123456789" } }, { id: "production-incident", name: "Production", intents: ["prod_incident"], workflowId: "prod-flow", mode: "read_only", channel: { type: "model" }, requiredContext: ["traceId"], skillIds: [], allowedCapabilities: [], systemPrompt: "", environmentPolicy: "" });
  assert.equal(decision.workflowId, "prod-flow");
  assert.equal(decision.mode, "read_only");
});

import test from "node:test";
import assert from "node:assert/strict";
import { ContextBuilder } from "./context-builder.js";
import { ServiceRegistry } from "./service-registry.js";
import type { IntentResult } from "../intent/types.js";

test("builds a production-safe context and resolves MCP providers without enabling mutations", () => {
  const intent: IntentResult = { intent: "prod_incident", confidence: 0.9, source: { channel: "web", type: "chat" }, context: { environment: "production", service: "orders", traceId: "abcdef0123456789" }, entities: {}, missingFields: [], suggestedAgent: "production-incident", requiredCapabilities: ["log.search"] };
  const services = { find: () => ({ id: "orders", name: "Orders", environments: ["production"], runtime: { framework: "Spring Boot" }, observability: { logService: "loki", metricsService: "prometheus", traceService: "tempo" } }) } as unknown as ServiceRegistry;
  const bindings = { resolve: () => [{ provider: "loki", server: "logs-prod", capability: "log.search" }, { provider: "tempo", server: "traces-prod", capability: "trace.query" }] } as any;
  const profile = { id: "production-incident", name: "Production", mode: "read_only", skillIds: ["logging/log-analysis"], allowedCapabilities: ["log.search"], environmentPolicy: "read only" } as any;
  const context = new ContextBuilder(services, bindings).build(intent, profile);
  assert.equal(context.safety.readOnly, true);
  assert.equal(context.safety.automaticChangesAllowed, false);
  assert.equal(context.incident.traceId, "abcdef0123456789");
  assert.deepEqual(context.mcpRouting, [{ provider: "loki", server: "logs-prod", capability: "log.search" }, { provider: "tempo", server: "traces-prod", capability: "trace.query" }]);
});

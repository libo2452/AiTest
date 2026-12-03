import type { IntentResult } from "./types.js";
export interface RouteDecision { workflowId?: string; agentId: string; mode: "automatic" | "read_only" | "human_confirmation"; reason: string; }
export class IntentRouter {
 route(intent: IntentResult): RouteDecision {
  if (intent.missingFields.length) return { agentId: intent.suggestedAgent, mode: "human_confirmation", reason: "Required incident context is missing: " + intent.missingFields.join(", ") };
  if (intent.intent === "prod_incident") return { workflowId: "production-incident-workflow", agentId: "production-incident", mode: "read_only", reason: "Production diagnostics are restricted to read-only operations" };
  if (intent.intent === "test_incident") return { workflowId: "test-incident-workflow", agentId: "test-incident", mode: "automatic", reason: "Test environment diagnostics may run automatically" };
  return { agentId: intent.suggestedAgent, mode: "automatic", reason: "No specialized workflow matched" };
 }
}

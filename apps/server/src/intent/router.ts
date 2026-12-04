import type { IntentResult } from "./types.js";
import type { AgentProfile } from "../agents/profile-registry.js";
export interface RouteDecision { workflowId?: string; agentId: string; mode: "automatic" | "read_only" | "human_confirmation"; reason: string; }
export class IntentRouter {
 route(intent: IntentResult, profile?: AgentProfile): RouteDecision {
  const missing = profile?.requiredContext.filter(field => {
   const value = (intent.context as Record<string, unknown>)[field];
   return value === undefined || value === null || value === "";
  }) ?? intent.missingFields;
  if (missing.length) return { agentId: profile?.id ?? intent.suggestedAgent, mode: "human_confirmation", reason: "Required incident context is missing: " + missing.join(", ") };
  if (profile) return { workflowId: profile.workflowId, agentId: profile.id, mode: profile.mode, reason: profile.environmentPolicy || "Routed by configured agent profile" };
  if (intent.intent === "prod_incident") return { workflowId: "production-incident-workflow", agentId: "production-incident", mode: "read_only", reason: "Production diagnostics are restricted to read-only operations" };
  if (intent.intent === "test_incident") return { workflowId: "test-incident-workflow", agentId: "test-incident", mode: "automatic", reason: "Test environment diagnostics may run automatically" };
  return { agentId: intent.suggestedAgent, mode: "automatic", reason: "No specialized workflow matched" };
 }
}

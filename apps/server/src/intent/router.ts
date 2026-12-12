import type { IntentResult } from "./types.js";
import type { AgentProfile } from "../agents/profile-registry.js";
export interface RouteDecision { agentId: string; mode: "automatic" | "read_only" | "human_confirmation"; reason: string; }
export class IntentRouter {
 route(intent: IntentResult, profile?: AgentProfile): RouteDecision {
  const missing = profile?.requiredContext.filter(field => {
   const value = (intent.context as Record<string, unknown>)[field];
   return value === undefined || value === null || value === "";
  }) ?? intent.missingFields;
  if (missing.length) return { agentId: profile?.id ?? intent.suggestedAgent, mode: "human_confirmation", reason: "Required context is missing: " + missing.join(", ") };
  if (profile) return { agentId: profile.id, mode: profile.mode, reason: profile.environmentPolicy || "Executed with the explicitly selected Agent profile" };
  if (intent.intent === "prod_incident") return { agentId: intent.suggestedAgent, mode: "read_only", reason: "Production diagnostics are restricted to read-only operations" };
  return { agentId: intent.suggestedAgent, mode: "automatic", reason: "No explicit Agent profile selected" };
 }
}

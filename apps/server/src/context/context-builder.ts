import type { IntentResult } from "../intent/types.js";
import type { AgentProfile } from "../agents/profile-registry.js";
import type { ServiceRegistry } from "./service-registry.js";
import type { McpBindingRegistry, McpRouteHint } from "../mcp/bindings.js";

export interface IncidentContext {
  schemaVersion: 1;
  intent: string;
  profile: { id: string; name: string; mode: AgentProfile["mode"]; skills: string[]; allowedCapabilities: string[]; environmentPolicy: string };
  incident: { source: IntentResult["source"]; environment: string; service?: string; traceId?: string; timeRange?: IntentResult["context"]["timeRange"]; missingFields: string[] };
  service?: unknown;
  mcpRouting: McpRouteHint[];
  safety: { readOnly: boolean; automaticChangesAllowed: false; requireEvidenceForConclusions: true };
}
export class ContextBuilder {
  constructor(private readonly services: ServiceRegistry, private readonly bindings?: McpBindingRegistry) {}
  build(intent: IntentResult, profile: AgentProfile, message = "", environmentOverride?: string): IncidentContext {
    const environment = environmentOverride ?? intent.context.environment ?? "unknown";
    const service = this.services.find(intent.context.service) ?? this.services.findMentioned(message);
    const serviceAllowed = !service || environment === "unknown" || service.environments.includes(environment as "test" | "staging" | "production");
    const serviceId = intent.context.service ?? (serviceAllowed ? service?.id : undefined);
    const mcpRouting = service && serviceAllowed ? this.bindings?.resolve(service.observability) ?? [] : [];
    return {
      schemaVersion: 1,
      intent: intent.intent,
      profile: { id: profile.id, name: profile.name, mode: profile.mode, skills: profile.skillIds, allowedCapabilities: profile.allowedCapabilities, environmentPolicy: profile.environmentPolicy },
      incident: { source: intent.source, environment, ...(serviceId ? { service: serviceId } : {}), ...(intent.context.traceId ? { traceId: intent.context.traceId } : {}), ...(intent.context.timeRange ? { timeRange: intent.context.timeRange } : {}), missingFields: intent.missingFields },
      ...(service && serviceAllowed ? { service } : {}),
      mcpRouting,
      safety: { readOnly: environment === "production" || profile.mode === "read_only", automaticChangesAllowed: false, requireEvidenceForConclusions: true }
    };
  }
}

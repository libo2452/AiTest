export type IntentName = "general_chat" | "test_incident" | "prod_incident" | "code_analysis" | "config_query" | "log_query" | "deployment_analysis";
export interface NormalizedMessage { id: string; channel: string; sourceType: "chat" | "webhook" | "alert" | "github" | "schedule" | "unknown"; text: string; receivedAt: string; metadata: Record<string, unknown>; }
export interface IntentContext { environment?: "test" | "staging" | "production" | "unknown"; service?: string; traceId?: string; timeRange?: { start: string; end: string }; }
export interface IntentResult { intent: IntentName; confidence: number; source: { channel: string; type: NormalizedMessage["sourceType"] }; context: IntentContext; entities: Record<string, unknown>; missingFields: string[]; suggestedAgent: string; requiredCapabilities: string[]; }
export interface IntentRule { intent: IntentName; confidence: number; patterns: RegExp[]; capabilities: string[]; }

import type { IntentName } from "../intent/types.js";
export interface WorkflowStep { id: string; type: "plugin" | "skill" | "agent" | "deployment"; capability?: string; plugin?: string; action?: string; skill?: string; agent?: string; planFrom?: string; timeoutMs?: number; onError?: "stop" | "continue"; }
export interface WorkflowDefinition { id: string; name: string; trigger: { intents: IntentName[] }; context?: { environment?: string }; steps: WorkflowStep[]; output?: { format?: string }; }

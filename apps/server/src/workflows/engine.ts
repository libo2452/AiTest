import type { PluginRegistry } from "../plugins/registry.js";
import type { SkillLoader } from "../plugins/skill-loader.js";
import type { WorkflowDefinition, WorkflowStep } from "./types.js";
import type { PluginContext } from "../plugins/types.js";
export interface WorkflowStepResult { stepId: string; type: WorkflowStep["type"]; status: "completed" | "failed"; output?: unknown; error?: string; }
export interface WorkflowExecutionResult { workflowId: string; status: "completed" | "partial" | "failed"; steps: WorkflowStepResult[]; outputs: Record<string, unknown>; finalOutput?: unknown; }
export interface WorkflowExecutionOptions {
 deploymentExecutor?: (step: WorkflowStep, values: { message: string; outputs: Record<string, unknown>; context: PluginContext; signal?: AbortSignal }) => Promise<unknown>;
 plugins: PluginRegistry; skills: SkillLoader; context: PluginContext; signal?: AbortSignal;
 agentExecutor: (agentId: string, values: Record<string, unknown>) => Promise<unknown>;
 onEvent?: (event: { type: string; workflowId: string; stepId?: string; status?: string; durationMs?: number; error?: string; output?: unknown }) => void;
 resume?: { completedStepIds: string[]; outputs: Record<string, unknown> };
}
export class WorkflowEngine {
 async execute(definition: WorkflowDefinition, message: string, options: WorkflowExecutionOptions): Promise<WorkflowExecutionResult> {
  const outputs: Record<string, unknown> = {}, steps: WorkflowStepResult[] = [], authorizedCapabilities = new Set(options.context.authorizedCapabilities ?? []); let finalOutput: unknown;
  for (const step of definition.steps) {
   if (options.resume?.completedStepIds.includes(step.id)) {
    outputs[step.id] = options.resume.outputs[step.id];
    if (step.type === "agent") finalOutput = outputs[step.id];
    steps.push({ stepId: step.id, type: step.type, status: "completed", output: outputs[step.id] });
    continue;
   }
   if (options.signal?.aborted) throw new DOMException("Workflow execution stopped", "AbortError");
   const startedAt = Date.now(); options.onEvent?.({ type: "workflow.step.started", workflowId: definition.id, stepId: step.id });
   try {
    let output: unknown;
    if (step.type === "plugin") { if (!step.capability) throw new Error("Plugin step requires a capability"); output = await options.plugins.execute(step.capability, { message, context: options.context, previous: outputs }, { ...options.context, authorizedCapabilities: [...authorizedCapabilities] }); }
    else if (step.type === "skill") { if (!step.skill) throw new Error("Skill step requires a skill id"); output = await options.skills.load(step.skill); const skill = output as { capabilities?: unknown }; if (Array.isArray(skill.capabilities)) for (const capability of skill.capabilities) if (typeof capability === "string" && (!options.context.capabilityCeiling || options.context.capabilityCeiling.includes(capability))) authorizedCapabilities.add(capability); }
    else if (step.type === "agent") { if (!step.agent) throw new Error("Agent step requires an agent id"); output = await options.agentExecutor(step.agent, { message, context: options.context, outputs, authorizedCapabilities: [...authorizedCapabilities] }); finalOutput = output; }
    else { if (!options.deploymentExecutor) throw new Error("Deployment step is not configured"); output = await options.deploymentExecutor(step, { message, outputs, context: options.context, signal: options.signal }); }
    outputs[step.id] = output; steps.push({ stepId: step.id, type: step.type, status: "completed", output });
    options.onEvent?.({ type: "workflow.step.completed", workflowId: definition.id, stepId: step.id, status: "completed", durationMs: Date.now() - startedAt, output });
   } catch (error) {
    if (options.signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
    const reason = error instanceof Error ? error.message : "Workflow step failed"; steps.push({ stepId: step.id, type: step.type, status: "failed", error: reason }); outputs[step.id] = { error: reason };
    options.onEvent?.({ type: "workflow.step.failed", workflowId: definition.id, stepId: step.id, status: "failed", durationMs: Date.now() - startedAt, error: reason });
    if (step.type === "deployment" || step.onError !== "continue") return { workflowId: definition.id, status: "failed", steps, outputs };
   }
  }
  const failed = steps.some(step => step.status === "failed");
  return { workflowId: definition.id, status: failed ? "partial" : "completed", steps, outputs, ...(finalOutput === undefined ? {} : { finalOutput }) };
 }
}

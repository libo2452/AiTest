import type { AgentDefinition, ChatMessage, ModelProvider, RunResult } from "./types.js";
import { ToolRegistry } from "./tool-registry.js";

export interface RuntimeEvent {
  type: "model.started" | "model.completed" | "tool.started" | "tool.completed";
  step: number;
  toolName?: string;
  durationMs?: number;
  input?: unknown;
  output?: unknown;
  error?: string;
}
type EventHandler = (event: RuntimeEvent) => void;

export class AgentRuntime {
  constructor(private readonly model: ModelProvider, private readonly tools: ToolRegistry) {}
  async run(agent: AgentDefinition, input: string | import("./types.js").ChatContentPart[], history: ChatMessage[] = [], context = "", onEvent?: EventHandler): Promise<RunResult> {
    return this.execute(agent, input, history, context, undefined, undefined, onEvent);
  }
  async runStream(agent: AgentDefinition, input: string | import("./types.js").ChatContentPart[], history: ChatMessage[], context: string, signal: AbortSignal, onDelta: (content: string) => void, onEvent?: EventHandler): Promise<RunResult> {
    return this.execute(agent, input, history, context, signal, onDelta, onEvent);
  }
  private async execute(agent: AgentDefinition, input: string | import("./types.js").ChatContentPart[], history: ChatMessage[], context: string, signal?: AbortSignal, onDelta?: (content: string) => void, onEvent?: EventHandler): Promise<RunResult> {
    const messages: ChatMessage[] = [{ role: "system", content: agent.systemPrompt + context }, ...history, { role: "user", content: input as string }];
    let toolCalls = 0, content = "";
    for (let step = 1; step <= agent.maxSteps; step++) {
      if (signal?.aborted) throw new DOMException("Generation stopped", "AbortError");
      const request = { messages, tools: this.tools.schemas(agent.tools) };
      const startedAt = Date.now();
      onEvent?.({ type: "model.started", step });
      const response = signal && this.model.stream
        ? await this.model.stream(request, signal, delta => { content += delta; onDelta?.(delta); })
        : await this.model.chat(request);
      onEvent?.({ type: "model.completed", step, durationMs: Date.now() - startedAt });
      const message = response.choices[0]?.message;
      if (!message) throw new Error("Model returned an empty response");
      messages.push(message);
      const calls = message.tool_calls ?? [];
      if (!calls.length) return { content: content || message.content || "", steps: step, toolCalls };
      for (const call of calls) {
        if (signal?.aborted) throw new DOMException("Generation stopped", "AbortError");
        let args: unknown;
        try { args = JSON.parse(call.function.arguments || "{}"); }
        catch { args = {}; }
        const toolStartedAt = Date.now();
        onEvent?.({ type: "tool.started", step, toolName: call.function.name, input: args });
        let result: unknown;
        try {
          result = await this.tools.execute(call.function.name, args);
          onEvent?.({ type: "tool.completed", step, toolName: call.function.name, durationMs: Date.now() - toolStartedAt, output: result });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Tool execution failed";
          result = { error: message };
          onEvent?.({ type: "tool.completed", step, toolName: call.function.name, durationMs: Date.now() - toolStartedAt, error: message });
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
        toolCalls++;
      }
    }
    throw new Error("Agent exceeded maximum steps (" + agent.maxSteps + ")");
  }
}

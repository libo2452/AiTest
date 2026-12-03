import type { AgentDefinition, ChatMessage, ModelProvider, RunResult } from "./types.js";
import { ToolRegistry } from "./tool-registry.js";
export class AgentRuntime {
  constructor(private readonly model: ModelProvider, private readonly tools: ToolRegistry) {}
  async run(agent: AgentDefinition, input: string, history: ChatMessage[] = [], context = ""): Promise<RunResult> {
    return this.execute(agent, input, history, context);
  }
  async runStream(agent: AgentDefinition, input: string, history: ChatMessage[], context: string, signal: AbortSignal, onDelta: (content: string) => void): Promise<RunResult> {
    return this.execute(agent, input, history, context, signal, onDelta);
  }
  private async execute(agent: AgentDefinition, input: string, history: ChatMessage[], context: string, signal?: AbortSignal, onDelta?: (content: string) => void): Promise<RunResult> {
    const messages: ChatMessage[] = [{ role: "system", content: agent.systemPrompt + context }, ...history, { role: "user", content: input }];
    let toolCalls = 0, content = "";
    for (let step = 1; step <= agent.maxSteps; step++) {
      if (signal?.aborted) throw new DOMException("Generation stopped", "AbortError");
      const request = { messages, tools: this.tools.schemas(agent.tools) };
      const response = signal && this.model.stream ? await this.model.stream(request, signal, delta => { content += delta; onDelta?.(delta); }) : await this.model.chat(request);
      const message = response.choices[0]?.message;
      if (!message) throw new Error("Model returned an empty response");
      messages.push(message);
      const calls = message.tool_calls ?? [];
      if (!calls.length) return { content: content || message.content || "", steps: step, toolCalls };
      for (const call of calls) {
        if (signal?.aborted) throw new DOMException("Generation stopped", "AbortError");
        let result: unknown;
        try { result = await this.tools.execute(call.function.name, JSON.parse(call.function.arguments || "{}")); }
        catch (error) { result = { error: error instanceof Error ? error.message : "Tool execution failed" }; }
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) }); toolCalls++;
      }
    }
    throw new Error("Agent exceeded maximum steps (" + agent.maxSteps + ")");
  }
}
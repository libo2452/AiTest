import type { AgentDefinition, ChatMessage, ModelProvider, RunResult } from "./types.js";
import { ToolRegistry } from "./tool-registry.js";

export class AgentRuntime {
  constructor(
    private readonly model: ModelProvider,
    private readonly tools: ToolRegistry,
  ) {}

  async run(agent: AgentDefinition, input: string): Promise<RunResult> {
    const messages: ChatMessage[] = [
      { role: "system", content: agent.systemPrompt },
      { role: "user", content: input },
    ];
    let toolCalls = 0;

    for (let step = 1; step <= agent.maxSteps; step++) {
      const response = await this.model.chat({
        messages,
        tools: this.tools.schemas(agent.tools),
      });
      const message = response.choices[0]?.message;
      if (!message) throw new Error("Model returned an empty response");

      messages.push(message);
      const calls = message.tool_calls ?? [];
      if (calls.length === 0) {
        return { content: message.content ?? "", steps: step, toolCalls };
      }

      for (const call of calls) {
        let result: unknown;
        try {
          const args: unknown = JSON.parse(call.function.arguments || "{}");
          result = await this.tools.execute(call.function.name, args);
        } catch (error) {
          result = { error: error instanceof Error ? error.message : "Tool execution failed" };
        }
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(result),
        });
        toolCalls++;
      }
    }

    throw new Error(`Agent exceeded maximum steps (${agent.maxSteps})`);
  }
}

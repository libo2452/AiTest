import test from "node:test";
import assert from "node:assert/strict";
import { AgentRuntime } from "./runtime.js";
import { ToolRegistry } from "./tool-registry.js";
import type { AgentDefinition, ChatRequest, ChatResponse, ModelProvider } from "./types.js";

const agent: AgentDefinition = {
  id: "test",
  name: "Test",
  systemPrompt: "Be helpful",
  tools: ["sum"],
  maxSteps: 3,
};

test("runtime executes a tool and returns the model's final answer", async () => {
  const registry = new ToolRegistry();
  registry.register({
    name: "sum",
    description: "sum two numbers",
    parameters: { type: "object" },
    async execute(input) {
      const value = input as { a: number; b: number };
      return { value: value.a + value.b };
    },
  });

  let calls = 0;
  const model: ModelProvider = {
    async chat(request: ChatRequest): Promise<ChatResponse> {
      calls++;
      if (calls === 1) {
        return { choices: [{ finish_reason: "tool_calls", message: {
          role: "assistant",
          content: null,
          tool_calls: [{ id: "call-1", type: "function", function: { name: "sum", arguments: '{"a":2,"b":3}' } }],
        } }] };
      }
      assert.equal(request.messages.at(-1)?.role, "tool");
      assert.match(request.messages.at(-1)?.content ?? "", /5/);
      return { choices: [{ finish_reason: "stop", message: { role: "assistant", content: "结果是 5" } }] };
    },
  };

  const result = await new AgentRuntime(model, registry).run(agent, "2 + 3 等于多少？");
  assert.deepEqual(result, { content: "结果是 5", steps: 2, toolCalls: 1 });
});

test("runtime stops when maximum steps are exceeded", async () => {
  const registry = new ToolRegistry();
  registry.register({
    name: "sum",
    description: "sum",
    parameters: {},
    async execute() { return 1; },
  });
  const model: ModelProvider = {
    async chat() {
      return { choices: [{ finish_reason: "tool_calls", message: {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "call-loop", type: "function", function: { name: "sum", arguments: "{}" } }],
      } }] };
    },
  };

  await assert.rejects(
    () => new AgentRuntime(model, registry).run(agent, "loop"),
    /maximum steps/,
  );
});

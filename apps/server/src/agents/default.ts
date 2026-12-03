import type { AgentDefinition } from "../core/types.js";

export const defaultAgent: AgentDefinition = {
  id: "assistant",
  name: "Aether Assistant",
  systemPrompt: "You are Aether, a helpful AI assistant. Use tools when they improve accuracy. Reply in the user's language.",
  tools: ["calculator"],
  maxSteps: 5,
};

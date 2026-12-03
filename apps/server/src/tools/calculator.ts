import { z } from "zod";
import type { ToolDefinition } from "../core/types.js";

const inputSchema = z.object({
  operation: z.enum(["add", "subtract", "multiply", "divide"]),
  a: z.number(),
  b: z.number(),
});

export const calculatorTool: ToolDefinition = {
  name: "calculator",
  description: "Perform basic arithmetic on two numbers.",
  parameters: {
    type: "object",
    properties: {
      operation: { type: "string", enum: ["add", "subtract", "multiply", "divide"] },
      a: { type: "number", description: "First number" },
      b: { type: "number", description: "Second number" },
    },
    required: ["operation", "a", "b"],
    additionalProperties: false,
  },
  async execute(input) {
    const { operation, a, b } = inputSchema.parse(input);
    if (operation === "divide" && b === 0) throw new Error("Division by zero");
    const value = {
      add: () => a + b,
      subtract: () => a - b,
      multiply: () => a * b,
      divide: () => a / b,
    }[operation]();
    return { value };
  },
};

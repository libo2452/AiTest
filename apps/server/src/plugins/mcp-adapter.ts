import type { McpClient, PluginDefinition } from "./types.js";
export function createMcpPlugin(options: { id: string; name: string; version?: string; description: string; capabilities: Record<string, string>; client: McpClient }): PluginDefinition {
 return { id: options.id, name: options.name, version: options.version ?? "1.0.0", description: options.description, type: "mcp", capabilities: Object.keys(options.capabilities), async execute(input, context) {
  const requested = input && typeof input === "object" && "tool" in input ? String((input as { tool: unknown }).tool) : "";
  const toolName = options.capabilities[requested];
  if (!toolName) throw new Error("Unsupported MCP capability: " + requested);
  if (context.environment === "production" && context.mode !== "read_only") throw new Error("Production MCP calls are read-only");
  return options.client.callTool(toolName, input);
 } };
}

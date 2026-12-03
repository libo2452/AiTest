export type PluginType = "mcp" | "code" | "http";
export interface PluginContext {
 environment?: "test" | "staging" | "production" | "unknown";
 mode: "automatic" | "read_only" | "human_confirmation";
 /** Capabilities explicitly granted by successfully loaded Skills in this workflow. */
 authorizedCapabilities?: string[];
}
export interface PluginDefinition<I = unknown, O = unknown> { id: string; name: string; version: string; description: string; type: PluginType; capabilities: string[]; execute(input: I, context: PluginContext): Promise<O>; }
export interface McpToolDescriptor { name: string; description?: string; inputSchema?: Record<string, unknown>; }
export interface McpClient { listTools(): Promise<McpToolDescriptor[]>; callTool(name: string, input: unknown): Promise<unknown>; }

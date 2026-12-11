export type JsonSchema = Record<string, unknown>;
export interface ToolDefinition<T = unknown> { name: string; description: string; parameters: JsonSchema; execute(input: T): Promise<unknown>; }
export interface AgentDefinition { id: string; name: string; systemPrompt: string; tools: string[]; maxSteps: number; }
export type ChatContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } };
export interface ChatMessage { role: "system" | "user" | "assistant" | "tool"; content: string | ChatContentPart[] | null; tool_call_id?: string; tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>; }
export interface ChatRequest { messages: ChatMessage[]; tools?: Array<{ type: "function"; function: { name: string; description: string; parameters: JsonSchema } }>; }
export interface ChatResponse { choices: Array<{ message: ChatMessage; finish_reason: string | null }>; }
export interface ModelProvider { chat(request: ChatRequest): Promise<ChatResponse>; stream?(request: ChatRequest, signal: AbortSignal, onDelta: (content: string) => void): Promise<ChatResponse>; }
export interface RunResult { content: string; steps: number; toolCalls: number; }
import type { ChatRequest, ChatResponse, ModelProvider, ChatMessage } from "../core/types.js";
export class OpenAICompatibleProvider implements ModelProvider {
  constructor(private readonly baseUrl: string, private readonly apiKey: string, private readonly model: string) {}
  private validate(): void {
    const missing = [["AI_BASE_URL", this.baseUrl], ["AI_API_KEY", this.apiKey], ["AI_MODEL", this.model]].filter(([, value]) => !String(value ?? "").trim()).map(([name]) => name);
    if (missing.length) throw new Error("Missing model configuration: " + missing.join(", ") + ". Put these values in the repository-root .env file (next to package.json), then restart pnpm dev.");
  }
  private endpoint(): string { return this.baseUrl.replace(/\/$/, "") + "/chat/completions"; }
  private headers(): HeadersInit { return { "Content-Type": "application/json", Authorization: "Bearer " + this.apiKey }; }
  async chat(request: ChatRequest): Promise<ChatResponse> {
    this.validate();
    const response = await fetch(this.endpoint(), { method: "POST", headers: this.headers(), body: JSON.stringify({ model: this.model, ...request }) });
    if (!response.ok) throw new Error("Model API error (" + response.status + "): " + (await response.text()).slice(0, 500));
    return await response.json() as ChatResponse;
  }
  async stream(request: ChatRequest, signal: AbortSignal, onDelta: (content: string) => void): Promise<ChatResponse> {
    this.validate();
    const response = await fetch(this.endpoint(), { method: "POST", headers: this.headers(), signal, body: JSON.stringify({ model: this.model, ...request, stream: true }) });
    if (!response.ok) throw new Error("Model API error (" + response.status + "): " + (await response.text()).slice(0, 500));
    if (!response.body) throw new Error("Model API did not return a streaming response");
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = "", content = "", finishReason: string | null = null;
    const calls = new Map<number, { id: string; type: "function"; function: { name: string; arguments: string } }>();
    const consume = (line: string) => {
      if (!line.startsWith("data:")) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") return;
      let chunk: any; try { chunk = JSON.parse(payload); } catch { return; }
      const choice = chunk.choices?.[0], delta = choice?.delta;
      if (typeof delta?.content === "string" && delta.content) { content += delta.content; onDelta(delta.content); }
      for (const part of delta?.tool_calls ?? []) {
        const index = Number(part.index ?? 0), current = calls.get(index) ?? { id: "", type: "function" as const, function: { name: "", arguments: "" } };
        if (part.id) current.id = part.id;
        if (part.function?.name) current.function.name += part.function.name;
        if (part.function?.arguments) current.function.arguments += part.function.arguments;
        calls.set(index, current);
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason;
    };
    try {
      while (true) {
        const { value, done } = await reader.read(); if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/); buffer = lines.pop() ?? "";
        for (const line of lines) consume(line);
      }
      buffer += decoder.decode(); if (buffer.trim()) consume(buffer.trim());
    } finally { reader.releaseLock(); }
    const message: ChatMessage = { role: "assistant", content: content || null };
    if (calls.size) message.tool_calls = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call);
    return { choices: [{ message, finish_reason: finishReason }] };
  }
}
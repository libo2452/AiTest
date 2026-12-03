import type { ChatRequest, ChatResponse, ModelProvider } from "../core/types.js";

export class OpenAICompatibleProvider implements ModelProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly model: string,
  ) {}

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const missing = [
      ["AI_BASE_URL", this.baseUrl],
      ["AI_API_KEY", this.apiKey],
      ["AI_MODEL", this.model],
    ].filter(([, value]) => !String(value ?? "").trim()).map(([name]) => name);
    if (missing.length) {
      throw new Error(
        `Missing model configuration: ${missing.join(", ")}. Put these values in the repository-root .env file (next to package.json), then restart pnpm dev.`,
      );
    }

    const response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({ model: this.model, ...request }),
    });

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Model API error (${response.status}): ${detail.slice(0, 500)}`);
    }

    return (await response.json()) as ChatResponse;
  }
}

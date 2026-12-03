import type { ChatRequest, ChatResponse, ModelProvider } from "../core/types.js";

export class OpenAICompatibleProvider implements ModelProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly model: string,
  ) {}

  async chat(request: ChatRequest): Promise<ChatResponse> {
    if (!this.baseUrl || !this.apiKey || !this.model) {
      throw new Error("AI_BASE_URL, AI_API_KEY and AI_MODEL must be configured");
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

import type { ChatRequest, ChatResponse, ModelProvider } from "../core/types.js";
import { resolveModelConfig } from "../config/models.js";
import { OpenAICompatibleProvider } from "./openai-compatible.js";

export interface AgentModelOverride {
  baseUrl: string;
  model: string;
  apiKeyEnv: string;
}

export class ConfigurableModelProvider implements ModelProvider {
  constructor(private readonly override?: AgentModelOverride) {}
  private provider(): OpenAICompatibleProvider {
    if (!this.override) {
      const config = resolveModelConfig();
      return new OpenAICompatibleProvider(config.baseUrl, config.apiKey, config.model);
    }
    const apiKey = process.env[this.override.apiKeyEnv] ?? "";
    if (!apiKey.trim()) throw new Error(`Agent model is missing ${this.override.apiKeyEnv}. Configure that environment variable on the Aether server.`);
    return new OpenAICompatibleProvider(this.override.baseUrl, apiKey, this.override.model);
  }
  async chat(request: ChatRequest): Promise<ChatResponse> {
    return this.provider().chat(request);
  }
  async stream(request: ChatRequest, signal: AbortSignal, onDelta: (content: string) => void): Promise<ChatResponse> {
    return this.provider().stream!(request, signal, onDelta);
  }
}

import type { ChatRequest, ChatResponse, ModelProvider } from "../core/types.js";
import { modelRegistry } from "../config/models.js";
import { OpenAICompatibleProvider } from "./openai-compatible.js";
import { CodexModelProvider } from "./codex-model.js";
export class ConfigurableModelProvider implements ModelProvider {
  constructor(private readonly modelId?: string) {}
  private provider(): ModelProvider {
    const config = modelRegistry.resolve(this.modelId);
    if (config.providerType === "codex") return new CodexModelProvider(config.codexCommand, config.model || undefined);
    return new OpenAICompatibleProvider(config.baseUrl, config.apiKey, config.model);
  }
  async chat(request: ChatRequest): Promise<ChatResponse> { return this.provider().chat(request); }
  async stream(request: ChatRequest, signal: AbortSignal, onDelta: (content: string) => void): Promise<ChatResponse> {
    const provider = this.provider();
    if (!provider.stream) return provider.chat(request);
    return provider.stream(request, signal, onDelta);
  }
}

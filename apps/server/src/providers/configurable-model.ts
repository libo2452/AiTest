import type { ChatRequest, ChatResponse, ModelProvider } from "../core/types.js";
import { resolveModelConfig } from "../config/models.js";
import { OpenAICompatibleProvider } from "./openai-compatible.js";
export class ConfigurableModelProvider implements ModelProvider {
  async chat(request: ChatRequest): Promise<ChatResponse> {
    const config = resolveModelConfig();
    return new OpenAICompatibleProvider(config.baseUrl, config.apiKey, config.model).chat(request);
  }
  async stream(request: ChatRequest, signal: AbortSignal, onDelta: (content: string) => void): Promise<ChatResponse> {
    const config = resolveModelConfig();
    return new OpenAICompatibleProvider(config.baseUrl, config.apiKey, config.model).stream!(request, signal, onDelta);
  }
}
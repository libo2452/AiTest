import type { ChatRequest, ChatResponse, ModelProvider } from "../core/types.js";
import { modelRegistry } from "../config/models.js";
import { OpenAICompatibleProvider } from "./openai-compatible.js";
export class ConfigurableModelProvider implements ModelProvider {
 constructor(private readonly modelId?:string){}
 private provider(){const config=modelRegistry.resolve(this.modelId);return new OpenAICompatibleProvider(config.baseUrl,config.apiKey,config.model);}
 async chat(request:ChatRequest):Promise<ChatResponse>{return this.provider().chat(request);}
 async stream(request:ChatRequest,signal:AbortSignal,onDelta:(content:string)=>void):Promise<ChatResponse>{return this.provider().stream!(request,signal,onDelta);}
}

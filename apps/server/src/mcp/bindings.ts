import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parse } from "yaml";
export type McpEnvironment = "test" | "staging" | "production";
export interface McpBinding { provider: string; server: string; capabilities: string[]; environments?: McpEnvironment[]; }
export interface McpRouteHint { provider: string; server: string; capability: string; }
export class McpBindingRegistry {
 private bindings: McpBinding[] = [];
 async load(path = process.env.MCP_BINDINGS_PATH ?? resolve(process.cwd(), "config/mcp/bindings.yaml")): Promise<void> {
  let source: string;
  try { source = await readFile(path, "utf8"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") { this.bindings = []; return; } throw error; }
  const document = parse(source) as { bindings?: unknown };
  if (!Array.isArray(document?.bindings)) throw new Error("MCP bindings config must contain a bindings array");
  const parsed = document.bindings.map((value, index) => {
   if (!value || typeof value !== "object") throw new Error("Invalid MCP binding at index " + index);
   const item = value as Record<string, unknown>;
   if (typeof item.provider !== "string" || !/^[a-zA-Z0-9._-]{1,120}$/.test(item.provider)) throw new Error("Invalid MCP binding provider at index " + index);
   if (typeof item.server !== "string" || !/^[a-zA-Z0-9._-]{1,120}$/.test(item.server)) throw new Error("Invalid MCP binding server at index " + index);
   if (!Array.isArray(item.capabilities) || item.capabilities.length === 0 || item.capabilities.some(x => typeof x !== "string" || !/^[a-zA-Z0-9._-]{1,120}$/.test(x))) throw new Error("Invalid MCP binding capabilities at index " + index);
   if (item.environments !== undefined && (!Array.isArray(item.environments) || item.environments.length === 0 || item.environments.some(x => !["test", "staging", "production"].includes(String(x))))) throw new Error("Invalid MCP binding environments at index " + index);
   return { provider: item.provider, server: item.server, capabilities: [...new Set(item.capabilities as string[])], ...(item.environments ? { environments: [...new Set(item.environments as McpEnvironment[])] } : {}) };
  });
  const scopes = new Set<string>();
  for (const binding of parsed) for (const capability of binding.capabilities) {
   const environments = binding.environments ?? ["*"];
   for (const environment of environments) {
    const key = binding.provider + ":" + capability + ":" + environment;
    if (scopes.has(key) || (environment === "*" && [...scopes].some(existing => existing.startsWith(binding.provider + ":" + capability + ":")))) throw new Error("Duplicate MCP binding: " + key);
    if (environment !== "*" && scopes.has(binding.provider + ":" + capability + ":*")) throw new Error("Duplicate MCP binding: " + key);
    scopes.add(key);
   }
  }
  this.bindings = parsed;
 }
 resolve(observability: { logService?: string; metricsService?: string; traceService?: string }, environment?: McpEnvironment | "unknown"): McpRouteHint[] {
  const providers = [observability.logService, observability.metricsService, observability.traceService].filter((value): value is string => Boolean(value));
  return providers.flatMap(provider => this.bindings.filter(binding => binding.provider === provider && (!binding.environments || (environment !== undefined && environment !== "unknown" && binding.environments.includes(environment)))).flatMap(binding => binding.capabilities.map(capability => ({ provider, server: binding.server, capability }))));
 }
 list(): McpBinding[] { return this.bindings.map(binding => ({ ...binding, capabilities: [...binding.capabilities], ...(binding.environments ? { environments: [...binding.environments] } : {}) })); }
}
export const mcpBindingRegistry = new McpBindingRegistry();

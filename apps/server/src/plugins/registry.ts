import type { PluginContext, PluginDefinition } from "./types.js";
export class PluginRegistry {
 private readonly plugins = new Map<string, PluginDefinition<any, any>>();
 private readonly capabilities = new Map<string, string[]>();
 register(plugin: PluginDefinition): void {
  if (this.plugins.has(plugin.id)) throw new Error("Plugin already registered: " + plugin.id);
  for (const capability of plugin.capabilities) {
   const providers = this.capabilities.get(capability) ?? [];
   if (providers.length && (!plugin.route || providers.some(id => !this.get(id).route || this.get(id).route?.serverId === plugin.route?.serverId))) throw new Error("Capability already registered without a distinct MCP route: " + capability);
  }
  this.plugins.set(plugin.id, plugin);
  for (const capability of plugin.capabilities) this.capabilities.set(capability, [...(this.capabilities.get(capability) ?? []), plugin.id]);
 }
 get(id: string): PluginDefinition { const plugin = this.plugins.get(id); if (!plugin) throw new Error("Unknown plugin: " + id); return plugin; }
 resolve(capability: string, context: PluginContext): PluginDefinition {
  const ids = this.capabilities.get(capability) ?? [];
  const hint = context.mcpRouting?.find(route => route.capability === capability);
  if (!ids.length) throw new Error(hint ? "Configured MCP route is unavailable: " + hint.server + " for " + capability : "No plugin provides capability: " + capability);
  if (hint) {
   const selected = ids.map(id => this.get(id)).find(plugin => plugin.route?.serverId === hint.server);
   if (!selected) throw new Error("Configured MCP route is unavailable: " + hint.server + " for " + capability);
   return selected;
  }
  if (ids.length > 1) throw new Error("Multiple MCP servers provide " + capability + "; service routing context is required");
  return this.get(ids[0]!);
 }
 list(): Array<Pick<PluginDefinition, "id" | "name" | "version" | "description" | "type" | "capabilities">> { return [...this.plugins.values()].map(({ id, name, version, description, type, capabilities }) => ({ id, name, version, description, type, capabilities })); }
 async execute(capability: string, input: unknown, context: PluginContext): Promise<unknown> {
  if (context.environment === "production" && context.mode !== "read_only" && context.mode !== "human_confirmation") throw new Error("Production plugin execution requires read-only mode or explicit human confirmation");
  if (context.environment === "production" && context.mode === "human_confirmation") throw new Error("Human confirmation is required before production execution");
  return this.resolve(capability, context).execute(input, context);
 }
}

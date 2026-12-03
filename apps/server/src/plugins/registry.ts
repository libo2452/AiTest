import type { PluginContext, PluginDefinition } from "./types.js";
export class PluginRegistry {
 private readonly plugins = new Map<string, PluginDefinition<any, any>>();
 private readonly capabilities = new Map<string, string>();
 register(plugin: PluginDefinition): void {
  if (this.plugins.has(plugin.id)) throw new Error("Plugin already registered: " + plugin.id);
  for (const capability of plugin.capabilities) if (this.capabilities.has(capability)) throw new Error("Capability already registered: " + capability);
  this.plugins.set(plugin.id, plugin); for (const capability of plugin.capabilities) this.capabilities.set(capability, plugin.id);
 }
 get(id: string): PluginDefinition { const plugin = this.plugins.get(id); if (!plugin) throw new Error("Unknown plugin: " + id); return plugin; }
 resolve(capability: string): PluginDefinition { const id = this.capabilities.get(capability); if (!id) throw new Error("No plugin provides capability: " + capability); return this.get(id); }
 list(): Array<Pick<PluginDefinition, "id" | "name" | "version" | "description" | "type" | "capabilities">> { return [...this.plugins.values()].map(({ id, name, version, description, type, capabilities }) => ({ id, name, version, description, type, capabilities })); }
 async execute(capability: string, input: unknown, context: PluginContext): Promise<unknown> {
  if (context.environment === "production" && context.mode !== "read_only" && context.mode !== "human_confirmation") throw new Error("Production plugin execution requires read-only mode or explicit human confirmation");
  if (context.environment === "production" && context.mode === "human_confirmation") throw new Error("Human confirmation is required before production execution");
  return this.resolve(capability).execute(input, context);
 }
}

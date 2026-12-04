import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";
import { db, now } from "../storage/database.js";

export const serviceSchema = z.object({
  id: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/, "Service ID may contain only letters, numbers, dot, underscore and hyphen"),
  name: z.string().trim().min(1).max(120),
  aliases: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  environments: z.array(z.enum(["test", "staging", "production"])).min(1).default(["test", "staging", "production"]),
  runtime: z.object({ language: z.string().max(80).optional(), framework: z.string().max(120).optional(), version: z.string().max(80).optional(), platform: z.string().max(120).optional() }).default({}),
  repository: z.object({ url: z.string().max(500).optional(), defaultBranch: z.string().max(120).optional(), deployCommitRequired: z.boolean().default(true) }).default({}),
  dependencies: z.array(z.string().trim().min(1).max(120)).max(100).default([]),
  observability: z.object({ logService: z.string().max(120).optional(), metricsService: z.string().max(120).optional(), traceService: z.string().max(120).optional() }).default({}),
  slo: z.object({ availabilityTarget: z.string().max(80).optional(), latencyP95: z.string().max(80).optional() }).default({})
});
const documentSchema = z.object({ services: z.array(serviceSchema).default([]) });
export type ServiceDefinition = z.infer<typeof serviceSchema>;

export class ServiceRegistry {
  private services: ServiceDefinition[] = [];
  async load(file: string): Promise<void> {
    const document = documentSchema.parse(parse(await readFile(file, "utf8")));
    const merged = new Map(document.services.map(service => [service.id, service]));
    const stored = db.prepare("SELECT id,definition,deleted FROM service_registry").all() as { id: string; definition: string; deleted: number }[];
    for (const row of stored) {
      if (row.deleted) { merged.delete(row.id); continue; }
      const service = serviceSchema.parse(JSON.parse(row.definition));
      merged.set(service.id, service);
    }
    this.services = [...merged.values()].sort((a,b) => a.name.localeCompare(b.name));
  }
  find(idOrAlias?: string): ServiceDefinition | undefined {
    if (!idOrAlias) return undefined;
    const key = idOrAlias.toLowerCase();
    return this.services.find(service => service.id.toLowerCase() === key || service.name.toLowerCase() === key || service.aliases.some(alias => alias.toLowerCase() === key));
  }
  findMentioned(message: string): ServiceDefinition | undefined {
    const text = message.toLowerCase();
    return this.services.find(service => [service.id, service.name, ...service.aliases].some(value => value.length > 1 && text.includes(value.toLowerCase())));
  }
  list(): ServiceDefinition[] { return [...this.services]; }
  save(input: unknown): ServiceDefinition {
    const service = serviceSchema.parse(input);
    db.prepare("INSERT INTO service_registry(id,definition,updated_at,deleted) VALUES(?,?,?,0) ON CONFLICT(id) DO UPDATE SET definition=excluded.definition,updated_at=excluded.updated_at,deleted=0")
      .run(service.id, JSON.stringify(service), now());
    this.services = [...this.services.filter(item => item.id !== service.id), service].sort((a,b) => a.name.localeCompare(b.name));
    return service;
  }
  remove(id: string): boolean {
    if (!this.services.some(service => service.id === id)) return false;
    const existing = db.prepare("SELECT id FROM service_registry WHERE id=?").get(id);
    if (existing) db.prepare("UPDATE service_registry SET deleted=1,updated_at=? WHERE id=?").run(now(), id);
    else db.prepare("INSERT INTO service_registry(id,definition,updated_at,deleted) VALUES(?,?,?,1)").run(id, JSON.stringify({ id }), now());
    this.services = this.services.filter(service => service.id !== id);
    return true;
  }
}
export const serviceRegistry = new ServiceRegistry();

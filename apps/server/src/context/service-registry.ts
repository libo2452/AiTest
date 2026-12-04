import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";

const serviceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  aliases: z.array(z.string()).default([]),
  environments: z.array(z.enum(["test", "staging", "production"])).default(["test", "staging", "production"]),
  runtime: z.object({ language: z.string().optional(), framework: z.string().optional(), version: z.string().optional(), platform: z.string().optional() }).default({}),
  repository: z.object({ url: z.string().optional(), defaultBranch: z.string().optional(), deployCommitRequired: z.boolean().default(true) }).default({}),
  dependencies: z.array(z.string()).default([]),
  observability: z.object({ logService: z.string().optional(), metricsService: z.string().optional(), traceService: z.string().optional() }).default({}),
  slo: z.object({ availabilityTarget: z.string().optional(), latencyP95: z.string().optional() }).default({})
});
const documentSchema = z.object({ services: z.array(serviceSchema).default([]) });
export type ServiceDefinition = z.infer<typeof serviceSchema>;

export class ServiceRegistry {
  private services: ServiceDefinition[] = [];
  async load(file: string): Promise<void> {
    const document = documentSchema.parse(parse(await readFile(file, "utf8")));
    const ids = new Set<string>();
    for (const service of document.services) {
      if (ids.has(service.id)) throw new Error("Duplicate service id: " + service.id);
      ids.add(service.id);
    }
    this.services = document.services;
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
}

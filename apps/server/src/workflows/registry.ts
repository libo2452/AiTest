import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type { WorkflowDefinition } from "./types.js";
const stepSchema = z.object({ id: z.string().min(1), type: z.enum(["plugin", "skill", "agent"]), capability: z.string().optional(), plugin: z.string().optional(), action: z.string().optional(), skill: z.string().optional(), agent: z.string().optional(), onError: z.enum(["stop", "continue"]).optional() });
const schema = z.object({ id: z.string().min(1), name: z.string().min(1), trigger: z.object({ intents: z.array(z.string().min(1)).min(1) }), context: z.object({ environment: z.string().optional() }).optional(), steps: z.array(stepSchema).min(1), output: z.object({ format: z.string().optional() }).optional() });
export class WorkflowRegistry {
 private readonly workflows = new Map<string, WorkflowDefinition>();
 register(definition: WorkflowDefinition): void { const parsed = schema.parse(definition) as WorkflowDefinition; if (this.workflows.has(parsed.id)) throw new Error("Workflow already registered: " + parsed.id); this.workflows.set(parsed.id, parsed); }
 async loadYamlDirectory(directory: string): Promise<void> { const files = (await readdir(directory)).filter(file => file.endsWith(".yaml") || file.endsWith(".yml")).sort(); for (const file of files) { const raw = parse(await readFile(join(directory, file), "utf8")) as unknown; this.register(schema.parse(raw) as WorkflowDefinition); } }
 get(id: string): WorkflowDefinition { const item = this.workflows.get(id); if (!item) throw new Error("Unknown workflow: " + id); return item; }
 findByIntent(intent: string): WorkflowDefinition | undefined { return [...this.workflows.values()].find(item => item.trigger.intents.includes(intent as any)); }
 list(): WorkflowDefinition[] { return [...this.workflows.values()]; }
}

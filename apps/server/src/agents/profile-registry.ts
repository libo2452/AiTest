import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";

const profileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  intents: z.array(z.string().min(1)).min(1),
  workflowId: z.string().optional(),
  mode: z.enum(["automatic", "read_only", "human_confirmation"]),
  requiredContext: z.array(z.string()).default([]),
  skillIds: z.array(z.string()).default([]),
  allowedCapabilities: z.array(z.string()).default([]),
  systemPrompt: z.string().default(""),
  environmentPolicy: z.string().default("")
});
const documentSchema = z.object({ profiles: z.array(profileSchema) });
export type AgentProfile = z.infer<typeof profileSchema>;

export class AgentProfileRegistry {
  private readonly profiles = new Map<string, AgentProfile>();
  async load(file: string): Promise<void> {
    const document = documentSchema.parse(parse(await readFile(file, "utf8")));
    this.profiles.clear();
    for (const profile of document.profiles) {
      if (this.profiles.has(profile.id)) throw new Error("Duplicate agent profile: " + profile.id);
      this.profiles.set(profile.id, profile);
    }
  }
  findByIntent(intent: string): AgentProfile | undefined {
    return [...this.profiles.values()].find(profile => profile.intents.includes(intent));
  }
  get(id: string): AgentProfile | undefined { return this.profiles.get(id); }
  list(): AgentProfile[] { return [...this.profiles.values()]; }
}

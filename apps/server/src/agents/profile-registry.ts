import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";
import { db, now } from "../storage/database.js";

const modelSchema = z.object({
  baseUrl: z.string().url().max(500),
  model: z.string().min(1).max(200),
  apiKeyEnv: z.string().regex(/^[A-Z][A-Z0-9_]*$/).max(100)
}).optional();
const channelSchema = z.object({ type: z.enum(["model", "codex"]) }).default({ type: "model" });
const profileSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/i),
  name: z.string().min(1).max(100),
  intents: z.array(z.string().min(1)).min(1),
  workflowId: z.string().optional(),
  mode: z.enum(["automatic", "read_only", "human_confirmation"]),
  requiredContext: z.array(z.string()).default([]),
  skillIds: z.array(z.string()).default([]),
  allowedCapabilities: z.array(z.string()).default([]),
  systemPrompt: z.string().max(20000).default(""),
  environmentPolicy: z.string().max(5000).default(""),
  channel: channelSchema,
  model: modelSchema
}).superRefine((profile, ctx) => {
  if (profile.channel.type === "codex" && profile.model) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["model"], message: "Codex channel uses Codex CLI authentication; remove the model override" });
  }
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
    const rows = db.prepare("SELECT id,definition,deleted FROM agent_profiles").all() as Array<{id:string;definition:string;deleted:number}>;
    for (const row of rows) {
      if (row.deleted) this.profiles.delete(row.id);
      else this.profiles.set(row.id, profileSchema.parse(JSON.parse(row.definition)));
    }
  }
  findByIntent(intent: string): AgentProfile | undefined { return [...this.profiles.values()].find(profile => profile.intents.includes(intent)); }
  get(id: string): AgentProfile | undefined { return this.profiles.get(id); }
  list(): AgentProfile[] { return [...this.profiles.values()].sort((a,b)=>a.id.localeCompare(b.id)); }
  save(input: unknown): AgentProfile {
    const profile = profileSchema.parse(input);
    const duplicateIntent = [...this.profiles.values()].find(x=>x.id!==profile.id&&x.intents.some(intent=>profile.intents.includes(intent)));
    if (duplicateIntent) throw new Error("Intent already bound to agent: "+duplicateIntent.id);
    db.prepare("INSERT INTO agent_profiles(id,definition,updated_at,deleted) VALUES(?,?,?,0) ON CONFLICT(id) DO UPDATE SET definition=excluded.definition,updated_at=excluded.updated_at,deleted=0").run(profile.id,JSON.stringify(profile),now());
    this.profiles.set(profile.id,profile);
    return profile;
  }
  remove(id:string):void {
    if(!this.profiles.has(id)) throw new Error("Agent profile not found");
    db.prepare("INSERT INTO agent_profiles(id,definition,updated_at,deleted) VALUES(?,?,?,1) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,deleted=1").run(id,"{}",now());
    this.profiles.delete(id);
  }
}
export const agentProfileRegistry = new AgentProfileRegistry();

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { db, now } from "../storage/database.js";
import type { WorkflowDefinition } from "./types.js";
const stepSchema = z.object({ id: z.string().min(1).max(80), type: z.enum(["plugin", "skill", "agent", "deployment"]), capability: z.string().optional(), plugin: z.string().optional(), action: z.string().optional(), skill: z.string().optional(), agent: z.string().optional(), planFrom: z.string().optional(), timeoutMs: z.number().int().min(1000).max(1800000).optional(), onError: z.enum(["stop", "continue"]).optional() }).superRefine((step,ctx)=>{if(step.type==="plugin"&&!step.capability)ctx.addIssue({code:"custom",message:"Plugin 节点必须配置 capability",path:["capability"]});if(step.type==="skill"&&!step.skill)ctx.addIssue({code:"custom",message:"Skill 节点必须配置 skill",path:["skill"]});if(step.type==="agent"&&!step.agent)ctx.addIssue({code:"custom",message:"Agent 节点必须配置 agent",path:["agent"]});if(step.type==="deployment"&&!step.planFrom)ctx.addIssue({code:"custom",message:"Deployment 节点必须配置 planFrom，指向上游 Agent 节点",path:["planFrom"]});});
export const workflowSchema = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/i), name: z.string().min(1).max(120), trigger: z.object({ intents: z.array(z.string().min(1)).min(1) }), context: z.object({ environment: z.string().optional() }).optional(), steps: z.array(stepSchema).min(1).max(50), output: z.object({ format: z.string().optional() }).optional() }).superRefine((workflow,ctx)=>{const ids=new Set<string>();workflow.steps.forEach((step,index)=>{if(ids.has(step.id))ctx.addIssue({code:"custom",message:"节点 ID 重复: "+step.id,path:["steps",index,"id"]});ids.add(step.id);});if(!workflow.steps.some(step=>step.type==="agent"))ctx.addIssue({code:"custom",message:"Workflow 至少需要一个 Agent 节点",path:["steps"]});});
const overridesKey="workflow.overrides";
type Overrides={upserts:WorkflowDefinition[];deleted:string[]};
export class WorkflowRegistry {
 private readonly workflows = new Map<string, WorkflowDefinition>();
 private loadedDirectory?:string;
 register(definition: WorkflowDefinition): void { const parsed = workflowSchema.parse(definition) as WorkflowDefinition; if (this.workflows.has(parsed.id)) throw new Error("Workflow already registered: " + parsed.id); this.workflows.set(parsed.id, parsed); }
 async loadYamlDirectory(directory: string): Promise<void> { if(this.loadedDirectory===directory)return;const files = (await readdir(directory)).filter(file => file.endsWith(".yaml") || file.endsWith(".yml")).sort(); for (const file of files) { const raw = parse(await readFile(join(directory, file), "utf8")) as unknown; this.register(workflowSchema.parse(raw) as WorkflowDefinition); }this.loadedDirectory=directory;this.applyOverrides(); }
 private readOverrides():Overrides{const row=db.prepare("SELECT value FROM app_settings WHERE key=?").get(overridesKey) as {value:string}|undefined;if(!row)return{upserts:[],deleted:[]};try{const value=JSON.parse(row.value) as Partial<Overrides>;return{upserts:Array.isArray(value.upserts)?value.upserts:[],deleted:Array.isArray(value.deleted)?value.deleted:[]};}catch{return{upserts:[],deleted:[]};}}
 private applyOverrides(){const overrides=this.readOverrides();for(const id of overrides.deleted)this.workflows.delete(id);for(const definition of overrides.upserts)this.workflows.set(definition.id,workflowSchema.parse(definition) as WorkflowDefinition);}
 private writeOverrides(value:Overrides){db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(overridesKey,JSON.stringify(value),now());}
 save(input:unknown):WorkflowDefinition{const definition=workflowSchema.parse(input) as WorkflowDefinition;const overrides=this.readOverrides();overrides.deleted=overrides.deleted.filter(id=>id!==definition.id);overrides.upserts=overrides.upserts.filter(item=>item.id!==definition.id);overrides.upserts.push(definition);this.writeOverrides(overrides);this.workflows.set(definition.id,definition);return definition;}
 remove(id:string){if(!this.workflows.has(id))throw new Error("Workflow not found: "+id);const overrides=this.readOverrides();overrides.upserts=overrides.upserts.filter(item=>item.id!==id);if(!overrides.deleted.includes(id))overrides.deleted.push(id);this.writeOverrides(overrides);this.workflows.delete(id);}
 get(id: string): WorkflowDefinition { const item = this.workflows.get(id); if (!item) throw new Error("Unknown workflow: " + id); return item; }
 findByIntent(intent: string): WorkflowDefinition | undefined { return [...this.workflows.values()].find(item => item.trigger.intents.includes(intent as any)); }
 list(): WorkflowDefinition[] { return [...this.workflows.values()].sort((a,b)=>a.name.localeCompare(b.name)); }
 toYaml(id:string){return stringify(this.get(id));}
}
export const workflowRegistry=new WorkflowRegistry();

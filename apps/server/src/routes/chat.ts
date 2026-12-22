import { Hono } from "hono";
import { z } from "zod";
import { fileURLToPath } from "node:url";
import type { ChatMessage, AgentDefinition, RunResult } from "../core/types.js";
import { retrieveContext } from "../core/retrieval.js";
import { AgentRuntime, type RuntimeEvent } from "../core/runtime.js";
import { ToolRegistry } from "../core/tool-registry.js";
import { defaultAgent } from "../agents/default.js";
import { agentProfileRegistry } from "../agents/profile-registry.js";
import { serviceRegistry } from "../context/service-registry.js";
import { ContextBuilder } from "../context/context-builder.js";
import { mcpBindingRegistry } from "../mcp/bindings.js";
import { calculatorTool } from "../tools/calculator.js";
import { ConfigurableModelProvider } from "../providers/configurable-model.js";
import { modelRegistry } from "../config/models.js";
import { events, messages, runs, sessions } from "../storage/repositories.js";
import { db } from "../storage/database.js";
import { currentUserId } from "../middleware/auth.js";
import { normalizeMessage } from "../intent/normalizer.js";
import { intentClassifier as classifier, type IntentClassifier } from "../intent/classifier.js";
import { intentRuleStore } from "../intent/rule-store.js";
import { IntentRouter } from "../intent/router.js";
import { PluginRegistry } from "../plugins/registry.js";
import { SkillLoader } from "../plugins/skill-loader.js";
import { WorkflowEngine } from "../workflows/engine.js";
import { workflowRegistry } from "../workflows/registry.js";
import { executeWorkflowDeployment } from "./deployment.js";
import { ensureWorkflowDefinitions } from "./workflows.js";
import { getMcpManager } from "./mcp.js";
import { registerMcpPlugins } from "../plugins/mcp-plugin-bridge.js";
import { createMemory } from "./memory.js";
import { completeMemoryTurn } from "../memory/engine.js";
import { CodexCliAdapter } from "../agents/codex-adapter.js";
import { loadMcpServerConfigs } from "../mcp/config.js";
async function archiveCompletedTurn(userId: string, sessionId: string, userMessage: string, assistantMessage: string) {
 try { await completeMemoryTurn(userId, sessionId, userMessage, assistantMessage); }
 catch (error) { console.warn("[Memory] session archive failed:", error); }
}
function explicitMemoryContent(message: string): string | undefined {
 const value = message.trim();
 const leading = value.match(/^(?:请)?(?:帮我)?(?:记住|记下来|记一下|记下|写入记忆|保存到记忆(?:中)?)[：:，,\\s]+([\\s\\S]+)$/);
 if (leading?.[1]?.trim()) return leading[1].trim().replace(/[。！!]+$/, "");
 const trailing = value.match(/^(?:请)?(?:帮我)?(?:把|将)?([\\s\\S]+?)(?:记下来|记下|记一下|记住|写入记忆|保存到记忆(?:中)?)[。！!？?]*$/);
 if (trailing?.[1]?.trim()) return trailing[1].trim().replace(/[，,：:]$/, "");
 return undefined;
}

const schema = z.object({ message: z.string().trim().min(1).max(20000), imageDataUrls: z.array(z.string().max(28_000_000)).max(8).optional(), agentId: z.string().default("assistant"), sessionId: z.string().optional(), modelId: z.string().min(2).max(64).optional() });
const tools = new ToolRegistry(); tools.register(calculatorTool);
const runtime = new AgentRuntime(new ConfigurableModelProvider(), tools);
const intentRouter = new IntentRouter(), workflowEngine = new WorkflowEngine();
const skillLoader = new SkillLoader(fileURLToPath(new URL("../../../../skills/", import.meta.url)));
const profileRegistry = agentProfileRegistry;
let runtimeConfigLoad: Promise<void> | undefined;
async function ensureWorkflows() { await ensureWorkflowDefinitions(); }
async function ensureRuntimeConfig() {
 runtimeConfigLoad ??= Promise.all([profileRegistry.load(fileURLToPath(new URL("../../../../config/agents/profiles.yaml", import.meta.url))), serviceRegistry.load(fileURLToPath(new URL("../../../../config/context/services.yaml", import.meta.url))), mcpBindingRegistry.load(fileURLToPath(new URL("../../../../config/mcp/bindings.yaml", import.meta.url)))]).then(() => undefined);
 await runtimeConfigLoad;
}
interface RoutedExecution { result: RunResult; intent: ReturnType<IntentClassifier["classify"]>; workflowId?: string; workflowStatus?: string; }
export async function executeRoutedMessage(input: { userId: string; message: string; history: ChatMessage[]; sessionId?: string; onRuntimeEvent?: (event: RuntimeEvent) => void; onWorkflowEvent?: (event: object) => void; signal?: AbortSignal; onDelta?: (content: string) => void; modelId?: string; imageDataUrls?: string[]; agentId?: string; workflowId?: string; environment?: "test" | "staging" | "production" | "unknown"; workflowResume?: { completedStepIds: string[]; outputs: Record<string, unknown> }; }): Promise<RoutedExecution> {
 let retrieval = "";
 const memoryContent = explicitMemoryContent(input.message);
 if (memoryContent) {
  const saved = await createMemory({ userId: input.userId, content: memoryContent, category: "general", sourceSessionId: input.sessionId });
  retrieval = saved.indexed ? "The user explicitly asked to remember this information. It has been saved as a long-term memory." : "The user explicitly asked to remember this information. It has been saved in SQLite; vector indexing is currently unavailable.";
 }
 try { retrieval += await retrieveContext(input.userId, input.message, input.sessionId); } catch (error) { console.warn("Context retrieval unavailable:", error); }
 intentRuleStore.load(); intentRuleStore.apply();
 const intent = classifier.classify(normalizeMessage({ text: input.message, channel: "web", sourceType: "chat" }));
 await ensureRuntimeConfig();
 const profile = input.agentId ? profileRegistry.get(input.agentId) : undefined;
 const routed = intentRouter.route(intent, profile);
 await ensureWorkflows();
 const matchedWorkflow = workflowRegistry.findByIntent(intent.intent);
 const selectedWorkflowId = input.workflowId ?? profile?.workflowId ?? matchedWorkflow?.id;
 const decision = { ...routed, ...(selectedWorkflowId ? { workflowId: selectedWorkflowId } : {}), mode: input.environment === "production" ? "read_only" as const : routed.mode };
 input.onWorkflowEvent?.({ type: "intent.classified", intent, decision, profileId: profile?.id });
 if (!decision.workflowId) {
  if (intent.missingFields.length) retrieval += "\n\nRequired information is missing. Ask the user for: " + intent.missingFields.join(", ") + ". Do not invent it.";
  const selectedModel = modelRegistry.resolve(input.modelId ?? profile?.modelId);
  if (selectedModel.providerType === "codex") {
   if (input.imageDataUrls?.length) throw new Error("本地 Codex 通道暂不支持当前对话的图片附件，请切换到多模态模型处理图片。");
   const selectedSkills = profile?.skillIds ?? [];
   const loadedSkills = await Promise.all(selectedSkills.map(skillId => skillLoader.load(skillId)));
   const granted = [...new Set(loadedSkills.flatMap(skill => skill.capabilities ?? []))].filter(capability => (profile?.allowedCapabilities ?? []).includes(capability));
   const environment = input.environment ?? intent.context.environment ?? (intent.intent === "prod_incident" ? "production" : "unknown");
   const incidentContext = profile ? new ContextBuilder(serviceRegistry, mcpBindingRegistry).build(intent, profile, input.message, environment) : undefined;
   const manager = await getMcpManager();
   await manager.connectEnabled();
   const codex = new CodexCliAdapter(skillLoader, await loadMcpServerConfigs(), manager, selectedModel.codexCommand, selectedModel.model || undefined);
   const response = await codex.execute({
    prompt: [defaultAgent.systemPrompt, profile?.systemPrompt, profile?.environmentPolicy, retrieval, incidentContext ? "Task context (JSON):\n" + JSON.stringify(incidentContext, null, 2) : "", "Conversation history:\n" + input.history.map(message => message.role.toUpperCase() + ": " + (message.content ?? "")).join("\n"), "Current user task:\n" + input.message].filter(Boolean).join("\n\n"),
    skills: selectedSkills, authorizedCapabilities: granted,
    environment: environment === "production" || environment === "staging" || environment === "test" ? environment : undefined,
    mcpRouting: incidentContext?.mcpRouting, signal: input.signal, onDelta: input.onDelta
   });
   return { result: { content: response.content, steps: response.events, toolCalls: 0 }, intent };
  }
  const selectedRuntime = new AgentRuntime(new ConfigurableModelProvider(input.modelId ?? profile?.modelId), tools);
  const userContent = input.imageDataUrls?.length ? [{ type: "text" as const, text: input.message }, ...input.imageDataUrls.map(url => ({ type: "image_url" as const, image_url: { url, detail: "auto" as const } }))] : input.message;
  const result = input.signal && input.onDelta ? await selectedRuntime.runStream(defaultAgent, userContent, input.history, retrieval, input.signal, input.onDelta, input.onRuntimeEvent) : await selectedRuntime.run(defaultAgent, userContent, input.history, retrieval, input.onRuntimeEvent);
  return { result, intent };
 }
 const definition = workflowRegistry.get(decision.workflowId!);
 const environment = input.environment ?? intent.context.environment ?? (intent.intent === "prod_incident" ? "production" : definition.context?.environment as "test" | "staging" | undefined);
 const incidentContext = profile ? new ContextBuilder(serviceRegistry, mcpBindingRegistry).build(intent, profile, input.message, environment) : undefined;
 const workflowAgentProfiles = [...new Set(definition.steps.filter(step => step.type === "agent" && step.agent).map(step => step.agent!))].map(agentId => profileRegistry.get(agentId)).filter((item): item is NonNullable<typeof item> => Boolean(item));
 const executionProfiles = [...new Map([...(profile ? [profile] : []), ...workflowAgentProfiles].map(item => [item.id,item])).values()];
 const profileSkills = await Promise.all(executionProfiles.flatMap(item => item.skillIds.map(skillId => skillLoader.load(skillId))));
 const grantedBySkills = [...new Set(profileSkills.flatMap(skill => skill.capabilities ?? []))];
 const capabilityCeiling = [...new Set(executionProfiles.flatMap(item => item.allowedCapabilities))];
 const authorizedCapabilities = grantedBySkills.filter(capability => capabilityCeiling.includes(capability));
 input.onWorkflowEvent?.({ type: "agent.profiles.loaded", profileIds: executionProfiles.map(item => item.id), authorizedCapabilities, capabilityCeiling });
 const pluginRegistry = new PluginRegistry();
 const mcpManager = await getMcpManager();
 await mcpManager.connectEnabled();
 const registeredMcpTools = registerMcpPlugins(pluginRegistry, mcpManager);
 input.onWorkflowEvent?.({ type: "mcp.tools.registered", count: registeredMcpTools });
 const execution = await workflowEngine.execute(definition, input.message, {
  plugins: pluginRegistry, skills: skillLoader, context: { environment, mode: decision.mode, authorizedCapabilities, capabilityCeiling }, signal: input.signal, resume: input.workflowResume,
  onEvent: event => input.onWorkflowEvent?.(event),
  deploymentExecutor: async (step, values) => executeWorkflowDeployment({ userId: input.userId, planFrom: step.planFrom!, outputs: values.outputs, timeoutMs: step.timeoutMs, signal: values.signal, onEvent: event => input.onWorkflowEvent?.({ ...event, workflowId: definition.id, stepId: step.id }) }),
  async agentExecutor(agentId, values) {
   const selectedProfile = profileRegistry.get(agentId) ?? profile;
   const agentSkills = selectedProfile ? await Promise.all(selectedProfile.skillIds.map(skillId => skillLoader.load(skillId))) : [];
   const agentCapabilities = [...new Set(agentSkills.flatMap(skill => skill.capabilities ?? []))].filter(capability => (selectedProfile?.allowedCapabilities ?? []).includes(capability));
   const agentContext = selectedProfile ? new ContextBuilder(serviceRegistry, mcpBindingRegistry).build(intent, selectedProfile, input.message, environment) : incidentContext;
   const agentStep = definition.steps.find(step => step.type === "agent" && step.agent === agentId);
   const needsDeploymentPlan = Boolean(agentStep && definition.steps.some(step => step.type === "deployment" && step.planFrom === agentStep.id));
   const deploymentInstruction = needsDeploymentPlan ? "\n\nDEPLOYMENT HANDOFF CONTRACT: After investigating/fixing the bug and committing code, output the final response as a single valid JSON object (no Markdown fences or surrounding prose) with keys summary and deployments. deployments must be an array of objects: { serviceId, type: \"bug\"|\"requirement\", sourceId, environment, commitSha }. Include every service/environment that needs deployment. Do not invent serviceId or environment: derive them from repository/service context and configured deployment services; if uncertain, return an empty deployments array and explain uncertainty in summary. Do not include branch or pipelineId; the server resolves these from the service environment binding." : "";
   const workflowContext = retrieval + "\n\nIncident context (JSON):\n" + JSON.stringify(agentContext ?? {}, null, 2) + "\n\nWorkflow execution context (JSON; report unavailable tools honestly):\n" + JSON.stringify(values, null, 2) + deploymentInstruction;
   const selectedModel = input.modelId || selectedProfile?.modelId ? modelRegistry.resolve(input.modelId ?? selectedProfile?.modelId) : undefined;
   if (selectedProfile?.channel?.type === "codex" || selectedModel?.providerType === "codex") {
    const configs = await loadMcpServerConfigs();
    const command = selectedModel?.providerType === "codex" ? selectedModel.codexCommand : undefined;
    const model = selectedModel?.providerType === "codex" ? selectedModel.model || undefined : undefined;
    const codex = new CodexCliAdapter(skillLoader, configs, mcpManager, command, model);
    const codexResult = await codex.execute({
     prompt: [defaultAgent.systemPrompt, selectedProfile?.systemPrompt, selectedProfile?.environmentPolicy, workflowContext, "Conversation history:\n" + input.history.map(message => message.role.toUpperCase() + ": " + (message.content ?? "")).join("\n"), "Current user task:\n" + input.message].filter(Boolean).join("\n\n"),
     skills: selectedProfile?.skillIds ?? [], authorizedCapabilities: agentCapabilities, environment: environment === "production" || environment === "staging" || environment === "test" ? environment : undefined,
     mcpRouting: agentContext?.mcpRouting, signal: input.signal, onDelta: input.onDelta
    });
    return { content: codexResult.content, steps: codexResult.events, toolCalls: 0 };
   }
   const agent: AgentDefinition = { ...defaultAgent, id: agentId, name: selectedProfile?.name ?? agentId, systemPrompt: [defaultAgent.systemPrompt, selectedProfile?.systemPrompt, selectedProfile?.environmentPolicy].filter(Boolean).join("\n\n") };
   const selectedRuntime = new AgentRuntime(new ConfigurableModelProvider(input.modelId ?? selectedProfile?.modelId), tools);
   return input.signal && input.onDelta ? selectedRuntime.runStream(agent, input.message, input.history, workflowContext, input.signal, input.onDelta, input.onRuntimeEvent) : selectedRuntime.run(agent, input.message, input.history, workflowContext, input.onRuntimeEvent);
  }
 });
 let result = execution.finalOutput as RunResult | undefined;
 if (!result) throw new Error("Workflow did not produce a final agent response: " + execution.status);
 const deploymentOutputs = definition.steps.filter(step => step.type === "deployment").map(step => execution.outputs[step.id]).filter(Boolean);
 if (deploymentOutputs.length) result = { ...result, content: result.content + "\n\n### 部署结果\n" + deploymentOutputs.flatMap((item:any) => (item.deployments ?? []).map((deployment:any) => "- " + deployment.serviceName + " / " + deployment.environment + "：部署成功（流水线 " + deployment.externalRunId + "）")).join("\n") };
 input.onWorkflowEvent?.({ type: "workflow.completed", workflowId: definition.id, status: execution.status, steps: execution.steps });
 return { result, intent, workflowId: definition.id, workflowStatus: execution.status };
}
export const chatRoutes = new Hono();
chatRoutes.get("/messages/search",c=>{
 const uid=currentUserId(c),q=(c.req.query("q")??"").trim().slice(0,200),role=c.req.query("role")??"",channel=c.req.query("channel")??"",from=c.req.query("from")??"",to=c.req.query("to")??"",limit=Math.min(100,Math.max(1,Number(c.req.query("limit")??50))),offset=Math.max(0,Number(c.req.query("offset")??0));
 const clauses=["s.user_id=?"];const params:(string|number|null)[]=[uid];
 if(q){clauses.push("m.content LIKE ?");params.push("%"+q.replace(/[%_]/g,"")+"%");}
 if(role&&["user","assistant","system","tool"].includes(role)){clauses.push("m.role=?");params.push(role);}
 if(channel){clauses.push("s.channel=?");params.push(channel);}
 if(from){clauses.push("m.created_at>=?");params.push(from);}
 if(to){clauses.push("m.created_at<=?");params.push(to);}
 const where=clauses.join(" AND ");
 const total=(db.prepare("SELECT COUNT(*) AS count FROM messages m JOIN sessions s ON s.id=m.session_id WHERE "+where).get(...params) as {count:number}).count;
 const rows=db.prepare("SELECT m.id,m.session_id,m.role,m.content,m.metadata,m.created_at,s.title AS session_title,s.channel,s.agent_id FROM messages m JOIN sessions s ON s.id=m.session_id WHERE "+where+" ORDER BY m.created_at DESC LIMIT ? OFFSET ?").all(...params,limit,offset);
 return c.json({messages:rows,total,limit,offset});
});
chatRoutes.get("/messages/export.csv",c=>{
 const uid=currentUserId(c),q=(c.req.query("q")??"").trim().slice(0,200),role=c.req.query("role")??"",channel=c.req.query("channel")??"",from=c.req.query("from")??"",to=c.req.query("to")??"",clauses=["s.user_id=?"],params:(string|number|null)[]=[uid];
 if(q){clauses.push("m.content LIKE ?");params.push("%"+q.replace(/[%_]/g,"")+"%");}
 if(role&&["user","assistant","system","tool"].includes(role)){clauses.push("m.role=?");params.push(role);}
 if(channel){clauses.push("s.channel=?");params.push(channel);}
 if(from){clauses.push("m.created_at>=?");params.push(from);}
 if(to){clauses.push("m.created_at<=?");params.push(to);}
 const rows=db.prepare("SELECT m.created_at,s.title AS session_title,s.channel,m.role,m.content,m.metadata FROM messages m JOIN sessions s ON s.id=m.session_id WHERE "+clauses.join(" AND ")+" ORDER BY m.created_at DESC LIMIT 10000").all(...params) as Array<Record<string,unknown>>;
 const cell=(v:unknown)=>{const value=String(v??"").replace(/"/g,'""').replace(/[\\r\\n]+/g," ");const safe=/^[=+@-]/.test(value)?"'"+value:value;return '"' + safe + '"' ;};
 const csv=["created_at,session,channel,role,content,metadata",...rows.map(x=>[x.created_at,x.session_title,x.channel,x.role,x.content,x.metadata].map(cell).join(","))].join("\\r\\n");
 return new Response("\\uFEFF"+csv,{headers:{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="aether-messages.csv"',"Cache-Control":"no-store"}});
});
chatRoutes.post("/chat", async c => {
 const parsed = schema.safeParse(await c.req.json().catch(() => null)); if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
 const userId = currentUserId(c); let session = parsed.data.sessionId ? sessions.get(parsed.data.sessionId) : undefined;
 if (parsed.data.sessionId && (!session || session.user_id !== userId)) return c.json({ error: "Session not found" }, 404);
 session ??= sessions.create({ userId, agentId: parsed.data.agentId, title: parsed.data.message.slice(0, 48) });
 const sessionId = String(session.id), history = messages.list(sessionId).map((row: any) => ({ role: row.role as ChatMessage["role"], content: String(row.content) }));
 messages.add(sessionId, "user", parsed.data.message); const run = runs.start(sessionId, defaultAgent.id); events.add("run.started", { agentId: defaultAgent.id }, sessionId, run.id);
 try {
  const execution = await executeRoutedMessage({ userId, message: parsed.data.message, history, sessionId, modelId: parsed.data.modelId, agentId: parsed.data.agentId, imageDataUrls: parsed.data.imageDataUrls, onRuntimeEvent: event => events.add(event.type, event, sessionId, run.id), onWorkflowEvent: event => events.add(String((event as { type?: string }).type ?? "workflow.event"), event, sessionId, run.id) });
  const result = execution.result; messages.add(sessionId, "assistant", result.content, { runId: run.id, intent: execution.intent.intent, workflowId: execution.workflowId });
  await archiveCompletedTurn(userId, sessionId, parsed.data.message, result.content);
  runs.finish(run.id, result); events.add("run.completed", result, sessionId, run.id);
  return c.json({ sessionId, agentId: defaultAgent.id, ...result, routing: { intent: execution.intent, workflowId: execution.workflowId, workflowStatus: execution.workflowStatus } });
 } catch (error) { const message = error instanceof Error ? error.message : "Agent execution failed"; runs.fail(run.id, message); events.add("run.failed", { error: message }, sessionId, run.id); return c.json({ sessionId, error: message }, 502); }
});
async function executeWorkflowJob(jobId: string) {
 const job=db.prepare("SELECT * FROM workflow_jobs WHERE id=?").get(jobId) as any;
 if(!job || !["queued","retrying"].includes(job.status))return;
 const runId=String(job.run_id),sessionId=String(job.session_id),userId=String(job.user_id);
 const history=messages.list(sessionId).slice(0,-1).map((row:any)=>({role:row.role as ChatMessage["role"],content:String(row.content)}));
 db.prepare("UPDATE workflow_jobs SET status='running',started_at=COALESCE(started_at,?),updated_at=?,error=NULL WHERE id=?").run(new Date().toISOString(),new Date().toISOString(),jobId);
 db.prepare("UPDATE runs SET status='running' WHERE id=?").run(runId);
 events.add("workflow.run.started",{workflowId:job.workflow_id,source:"background-worker",attempt:job.attempts},sessionId,runId);
 try {
  const checkpoint=job.checkpoint_json?JSON.parse(job.checkpoint_json):{completedStepIds:[],outputs:{}};
  const execution=await executeRoutedMessage({userId,message:String(job.message),history,sessionId,workflowId:String(job.workflow_id),environment:job.environment as "test"|"staging"|"production",agentId:job.agent_id||undefined,modelId:job.model_id||undefined,workflowResume:checkpoint,
   onRuntimeEvent:event=>events.add(event.type,event,sessionId,runId),
   onWorkflowEvent:event=>{const item=event as {type?:string;stepId?:string;output?:unknown};events.add(String(item.type??"workflow.event"),event,sessionId,runId);if(item.type==="workflow.step.completed"&&item.stepId){const next={completedStepIds:[...new Set([...checkpoint.completedStepIds,item.stepId])],outputs:{...checkpoint.outputs,[item.stepId]:item.output}};db.prepare("UPDATE workflow_jobs SET checkpoint_json=?,updated_at=? WHERE id=?").run(JSON.stringify(next),new Date().toISOString(),jobId);checkpoint.completedStepIds=next.completedStepIds;checkpoint.outputs=next.outputs;}}
  });
  const result=execution.result;
  if(execution.workflowStatus==="failed"){
   const reason="Workflow 节点执行失败；请查看节点日志后重试";
   runs.fail(runId,reason);events.add("run.failed",{error:reason,workflowStatus:execution.workflowStatus},sessionId,runId);
   db.prepare("UPDATE workflow_jobs SET status='failed',error=?,finished_at=?,updated_at=? WHERE id=?").run(reason,new Date().toISOString(),new Date().toISOString(),jobId);
   return;
  }
  messages.add(sessionId,"assistant",result.content,{runId,workflowId:execution.workflowId,workflowStatus:execution.workflowStatus});
  await archiveCompletedTurn(userId,sessionId,String(job.message),result.content);
  runs.finish(runId,result);events.add("run.completed",result,sessionId,runId);
  db.prepare("UPDATE workflow_jobs SET status='completed',result_json=?,error=NULL,finished_at=?,updated_at=? WHERE id=?").run(JSON.stringify({result,status:execution.workflowStatus}),new Date().toISOString(),new Date().toISOString(),jobId);
 }catch(error){
  const reason=error instanceof Error?error.message:"Workflow execution failed";
  runs.fail(runId,reason);events.add("run.failed",{error:reason},sessionId,runId);
  db.prepare("UPDATE workflow_jobs SET status='failed',error=?,finished_at=?,updated_at=? WHERE id=?").run(reason,new Date().toISOString(),new Date().toISOString(),jobId);
 }
}
const activeWorkflowJobs=new Set<string>();
function scheduleWorkflowJob(jobId:string){
 if(activeWorkflowJobs.has(jobId))return;
 activeWorkflowJobs.add(jobId);
 setImmediate(()=>{void executeWorkflowJob(jobId).finally(()=>activeWorkflowJobs.delete(jobId));});
}
export function recoverWorkflowJobs(){
 const stamp=new Date().toISOString();
 db.prepare("UPDATE workflow_jobs SET status='failed',error='服务器在任务执行期间重启；可从运行历史重试',finished_at=?,updated_at=? WHERE status='running'").run(stamp,stamp);
 const queued=db.prepare("SELECT id FROM workflow_jobs WHERE status IN ('queued','retrying') ORDER BY created_at").all() as Array<{id:string}>;
 for(const job of queued)scheduleWorkflowJob(job.id);
}
chatRoutes.post("/workflows/:id/runs",async c=>{
 const body=await c.req.json().catch(()=>({})) as {message?:unknown;environment?:unknown;modelId?:unknown;agentId?:unknown};
 const message=typeof body.message==="string"?body.message.trim():"";
 if(!message||message.length>20000)return c.json({error:"运行消息不能为空且不能超过 20000 字符"},400);
 await ensureWorkflows();
 try{workflowRegistry.get(c.req.param("id"));}catch{return c.json({error:"Workflow not found"},404);}
 const environment:["test","staging","production"][number]=["test","staging","production"].includes(String(body.environment))?body.environment as any:"test";
 const userId=currentUserId(c);
 const session=sessions.create({userId,agentId:typeof body.agentId==="string"?body.agentId:defaultAgent.id,title:"[Workflow] "+message.slice(0,36)});
 const sessionId=String(session.id),run=runs.start(sessionId,defaultAgent.id),jobId=crypto.randomUUID(),stamp=new Date().toISOString();
 messages.add(sessionId,"user",message,{workflowId:c.req.param("id"),environment});
 events.add("run.started",{agentId:defaultAgent.id,workflowId:c.req.param("id"),environment,source:"workflow-manual"},sessionId,run.id);
 db.prepare("INSERT INTO workflow_jobs(id,run_id,session_id,user_id,workflow_id,message,environment,agent_id,model_id,status,attempts,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'queued',1,?,?)").run(jobId,run.id,sessionId,userId,c.req.param("id"),message,environment,typeof body.agentId==="string"?body.agentId:null,typeof body.modelId==="string"?body.modelId:null,stamp,stamp);
 events.add("workflow.run.queued",{workflowId:c.req.param("id"),jobId,environment},sessionId,run.id);
 scheduleWorkflowJob(jobId);
 return c.json({runId:run.id,jobId,workflowId:c.req.param("id"),status:"queued"},202);
});
chatRoutes.get("/workflows/runs/:runId/status",c=>{
 const job=db.prepare("SELECT id,run_id,workflow_id,status,attempts,error,result_json,created_at,updated_at,started_at,finished_at FROM workflow_jobs WHERE run_id=? AND user_id=?").get(c.req.param("runId"),currentUserId(c)) as any;
 if(!job)return c.json({error:"Workflow run not found"},404);
 return c.json({...job,result:job.result_json?JSON.parse(job.result_json):null});
});
chatRoutes.post("/workflows/runs/:runId/retry",c=>{
 const userId=currentUserId(c),job=db.prepare("SELECT * FROM workflow_jobs WHERE run_id=? AND user_id=?").get(c.req.param("runId"),userId) as any;
 if(!job)return c.json({error:"Workflow run not found"},404);
 if(!["failed"].includes(job.status))return c.json({error:"只有失败的 Workflow 才能重试"},409);
 const run=runs.start(String(job.session_id),defaultAgent.id),stamp=new Date().toISOString();
 db.prepare("UPDATE workflow_jobs SET run_id=?,status='retrying',attempts=attempts+1,error=NULL,result_json=NULL,finished_at=NULL,updated_at=? WHERE id=?").run(run.id,stamp,job.id);
 events.add("workflow.run.retry_queued",{workflowId:job.workflow_id,previousRunId:job.run_id,attempt:Number(job.attempts)+1},String(job.session_id),run.id);
 scheduleWorkflowJob(String(job.id));
 return c.json({runId:run.id,jobId:job.id,status:"retrying"},202);
});
chatRoutes.post("/chat/stream", async c => {
 const parsed = schema.safeParse(await c.req.json().catch(() => null)); if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
 const userId = currentUserId(c); let session = parsed.data.sessionId ? sessions.get(parsed.data.sessionId) : undefined;
 if (parsed.data.sessionId && (!session || session.user_id !== userId)) return c.json({ error: "Session not found" }, 404);
 session ??= sessions.create({ userId, agentId: parsed.data.agentId, title: parsed.data.message.slice(0, 48) });
 const sessionId = String(session.id), history = messages.list(sessionId).map((row: any) => ({ role: row.role as ChatMessage["role"], content: String(row.content) }));
 messages.add(sessionId, "user", parsed.data.message); const run = runs.start(sessionId, defaultAgent.id); events.add("run.started", { agentId: defaultAgent.id }, sessionId, run.id);
 const aborter = new AbortController(), abort = () => aborter.abort(); c.req.raw.signal.addEventListener("abort", abort, { once: true }); const encoder = new TextEncoder();
 const body = new ReadableStream<Uint8Array>({ start(controller) {
  const send = (value: unknown) => { if (!aborter.signal.aborted) controller.enqueue(encoder.encode("data: " + JSON.stringify(value) + "\n\n")); };
  void (async () => { send({ type: "session", sessionId, agentId: defaultAgent.id, runId: run.id });
   try {
    const execution = await executeRoutedMessage({ userId, message: parsed.data.message, history, sessionId, modelId: parsed.data.modelId, agentId: parsed.data.agentId, imageDataUrls: parsed.data.imageDataUrls, signal: aborter.signal, onDelta: content => send({ type: "delta", content }), onRuntimeEvent: event => { events.add(event.type, event, sessionId, run.id); send({ type: "run.event", event }); }, onWorkflowEvent: event => { events.add(String((event as { type?: string }).type ?? "workflow.event"), event, sessionId, run.id); send({ type: "run.event", event }); } });
    const result = execution.result; messages.add(sessionId, "assistant", result.content, { runId: run.id, intent: execution.intent.intent, workflowId: execution.workflowId });
    await archiveCompletedTurn(userId, sessionId, parsed.data.message, result.content);
    runs.finish(run.id, result); events.add("run.completed", result, sessionId, run.id); send({ type: "done", result, routing: { intent: execution.intent, workflowId: execution.workflowId, workflowStatus: execution.workflowStatus } });
   } catch (error) {
    if (aborter.signal.aborted || (error instanceof Error && error.name === "AbortError")) { runs.fail(run.id, "Generation cancelled"); events.add("run.cancelled", {}, sessionId, run.id); }
    else { const message = error instanceof Error ? error.message : "Agent execution failed"; runs.fail(run.id, message); events.add("run.failed", { error: message }, sessionId, run.id); send({ type: "error", error: message }); }
   } finally { c.req.raw.signal.removeEventListener("abort", abort); try { controller.close(); } catch {} }
  })();
 }, cancel() { aborter.abort(); } });
 return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
});

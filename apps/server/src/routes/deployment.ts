import { Hono } from "hono";
import { createHmac } from "node:crypto";
import { z } from "zod";
import { db, id, now } from "../storage/database.js";
import { currentUserId } from "../middleware/auth.js";

type Environment = string;
type DeploymentService = {
  id:string; name:string; psaId:string; repositoryUrl:string; repositorySubdirectory:string;
  environments:Record<string,{pipelineId:string;branch:string;enabled?:boolean}>;
  enabled:boolean; createdAt:string; updatedAt:string;
};
type RestConfig = { adapter:"columbus"; baseUrl:string; token:string; authHeader:"Authorization"; authPrefix:"Bearer "; triggerPath:string; statusPath:string; appKey:string; appId:""; cookie:"" };
function runtimeConfig():RestConfig {
 const baseUrl=process.env.AGENT_GATEWAY?.trim();
 const token=process.env.OPPO_AGENT_GATEWAY_API_KEY?.trim();
 if(!baseUrl)throw Error("请在 .env 中配置 AGENT_GATEWAY");
 if(!token)throw Error("请在服务端环境变量 OPPO_AGENT_GATEWAY_API_KEY 中配置 API Key");
 const url=new URL(baseUrl);
 if(!["http:","https:"].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error("AGENT_GATEWAY 必须是有效的 HTTP/HTTPS 基础地址");
 return {adapter:"columbus",baseUrl:url.toString().replace(/\/$/,""),token,authHeader:"Authorization",authPrefix:"Bearer ",triggerPath:"/columbus/api/pipeline/execute/whole",statusPath:"/columbus/api/pipeline/workflow/exec/stageRunningStatus?workflowId={runId}",appKey:"ai-agent",appId:"",cookie:""};
}
const environmentSchema=z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/);
const serviceSchema=z.object({
  id:z.string().trim().min(2).max(80).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
  name:z.string().trim().min(1).max(120),
  psaId:z.string().trim().min(1).max(120),
  repositoryUrl:z.string().url().max(1000),
  repositorySubdirectory:z.string().trim().max(500).default("").refine(value=>!value.startsWith("/")&&!value.split(/[\\/]+/).includes(".."),"Git 仓库子目录必须是仓库内的相对路径"),
  environments:z.record(environmentSchema,z.object({pipelineId:z.string().trim().min(1).max(200),branch:z.string().trim().min(1).max(200),enabled:z.boolean().optional()})).default({}),
  enabled:z.boolean().default(true)
}).refine(value=>Object.keys(value.environments).length>0,{message:"至少配置一个部署环境",path:["environments"]});
function publicConfig(){try{const c=runtimeConfig();return{configured:true,adapter:c.adapter,baseUrl:c.baseUrl,triggerPath:c.triggerPath,statusPath:c.statusPath,appKey:c.appKey,tokenConfigured:true,tokenSource:"OPPO_AGENT_GATEWAY_API_KEY",baseUrlSource:"AGENT_GATEWAY"};}catch(e){return{configured:false,adapter:"columbus",baseUrl:process.env.AGENT_GATEWAY??"",triggerPath:"/columbus/api/pipeline/execute/whole",statusPath:"/columbus/api/pipeline/workflow/exec/stageRunningStatus?workflowId={runId}",appKey:"ai-agent",tokenConfigured:Boolean(process.env.OPPO_AGENT_GATEWAY_API_KEY),error:e instanceof Error?e.message:"部署环境配置缺失",tokenSource:"OPPO_AGENT_GATEWAY_API_KEY",baseUrlSource:"AGENT_GATEWAY"};}}
function recordDeploymentEvent(runId:string,type:string,payload:Record<string,unknown>={}){db.prepare("INSERT INTO deployment_run_events(id,run_id,type,payload,created_at) VALUES(?,?,?,?,?)").run(id(),runId,type,JSON.stringify(payload),now());}
function serviceRow(row:any):DeploymentService{return JSON.parse(row.definition) as DeploymentService;}
function listServices(){return (db.prepare("SELECT definition FROM deployment_services WHERE deleted=0 ORDER BY json_extract(definition, '$.name') COLLATE NOCASE, id").all() as any[]).map(x=>JSON.parse(x.definition) as DeploymentService);}
function getService(serviceId:string){const row=db.prepare("SELECT definition FROM deployment_services WHERE id=? AND deleted=0").get(serviceId) as {definition:string}|undefined;return row?JSON.parse(row.definition) as DeploymentService:undefined;}
function safePath(path:string,values:Record<string,string>){return path.replace(/\{([a-zA-Z]+)\}/g,(_,key:string)=>{if(!values[key])throw Error("部署 API 路径缺少参数："+key);return encodeURIComponent(values[key]);});}
export function buildDeploymentPayload(input:{service:DeploymentService;type:"bug"|"requirement";sourceId:string;environment:Environment;branch:string;commitSha?:string;idempotencyKey:string}){
 return {idempotencyKey:input.idempotencyKey,sourceType:input.type,sourceId:input.sourceId,serviceId:input.service.id,serviceName:input.service.name,psaId:input.service.psaId,repositoryUrl:input.service.repositoryUrl,repositorySubdirectory:input.service.repositorySubdirectory,branch:input.branch,commitSha:input.commitSha??null,environment:input.environment,pipelineId:input.service.environments[input.environment]?.pipelineId};
}
export function mapColumbusWorkflowStatus(data:any):"completed"|"failed"|"running"{const stages=(data?.data?.stageStatusList??[]).map((stage:any)=>String(stage.stageStatus??"").toUpperCase());const tasks=(data?.data?.stageStatusList??[]).flatMap((stage:any)=>stage.taskStatusList??[]).map((task:any)=>String(task.taskStatus??"").toUpperCase());if(data?.fail===true||stages.includes("FAILED")||tasks.includes("FAILED"))return"failed";const workflow=String(data?.data?.workflowStatus??"").toUpperCase();if(["SUCCESS","SUCCEEDED","COMPLETED","FINISHED"].includes(workflow)||((stages.length>0||tasks.length>0)&&[...stages,...tasks].every((status:string)=>["SUCCESS","SUCCEEDED","COMPLETED"].includes(status))))return"completed";return"running";}
async function triggerRun(run:any, config:RestConfig){
 const payload=JSON.parse(run.request_json) as Record<string,unknown>;
 const pipelineId=String(payload.pipelineId??"");
 const path=safePath(config.triggerPath,{pipelineId});
 const headers:Record<string,string>={[config.authHeader]:config.authPrefix+config.token};
 if(config.adapter==="columbus"){if(config.appKey)headers["o-AppKey"]=config.appKey;if(config.appId)headers["O-AppId"]=config.appId;if(config.cookie)headers.Cookie=config.cookie;headers["Content-Type"]="application/x-www-form-urlencoded";}
 else{headers["Content-Type"]="application/json";headers["Idempotency-Key"]=String(payload.idempotencyKey);}
 const body=config.adapter==="columbus"?new URLSearchParams({pipelineId,branchName:String(payload.branch??"")}).toString():JSON.stringify(payload);
 const response=await fetch(new URL(path,config.baseUrl),{method:"POST",redirect:"manual",headers,body,signal:AbortSignal.timeout(20_000)});
 const raw=await response.text();let data:any;try{data=raw?JSON.parse(raw):{};}catch{data={raw:raw.slice(0,4000)};}
 if(response.status>=300&&response.status<400)throw Error("部署 API 不允许重定向");
 if(!response.ok)throw Error("部署 API 返回 "+response.status+": "+String(data.message??data.error??raw).slice(0,1000));
 if(config.adapter==="columbus"&&(data.success!==true||data.fail===true))throw Error("Columbus 流水线触发失败："+String(data.msg??"接口返回 success=false"));
 const externalRunId=String(data.runId??data.id??data.data?.runId??data.data?.id??(config.adapter==="columbus"?data.data:undefined)??"");
 if(!externalRunId)throw Error("部署 API 响应缺少 runId/id，无法跟踪流水线");
 db.prepare("UPDATE deployment_runs SET status='submitted',external_run_id=?,response_json=?,updated_at=? WHERE id=?").run(externalRunId,JSON.stringify(data).slice(0,10000),now(),run.id);recordDeploymentEvent(run.id,"deployment.submitted",{externalRunId,pipelineId,branch:payload.branch,response:data});
 return {externalRunId,response:data};
}
async function executeRun(runId:string){
 const run=db.prepare("SELECT * FROM deployment_runs WHERE id=?").get(runId) as any;if(!run)throw Error("部署任务不存在");
 if(run.status==="submitted"||run.status==="completed")return run;
 const config=runtimeConfig();
 db.prepare("UPDATE deployment_runs SET status='submitting',updated_at=? WHERE id=?").run(now(),runId);recordDeploymentEvent(runId,"deployment.submitting");
 try{const result=await triggerRun(run,config);return{...run,status:"submitted",external_run_id:result.externalRunId,response_json:JSON.stringify(result.response)};}
 catch(error){const message=error instanceof Error?error.message:String(error);db.prepare("UPDATE deployment_runs SET status='failed',error=?,updated_at=? WHERE id=?").run(message,now(),runId);recordDeploymentEvent(runId,"deployment.failed",{error:message});throw error;}
}
export const deploymentRoutes=new Hono();
deploymentRoutes.get("/deployments/config",c=>c.json(publicConfig()));
deploymentRoutes.get("/deployments/services",c=>c.json({services:listServices()}));
deploymentRoutes.post("/deployments/services",async c=>{const parsed=serviceSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"部署服务配置无效",details:parsed.error.flatten()},400);if(getService(parsed.data.id))return c.json({error:"服务 ID 已存在"},409);const ts=now(),service={...parsed.data,createdAt:ts,updatedAt:ts} as DeploymentService;db.prepare("INSERT INTO deployment_services(id,definition,updated_at) VALUES(?,?,?)").run(service.id,JSON.stringify(service),ts);return c.json({service},201);});
deploymentRoutes.put("/deployments/services/:id",async c=>{const parsed=serviceSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"部署服务配置无效",details:parsed.error.flatten()},400);if(parsed.data.id!==c.req.param("id"))return c.json({error:"服务 ID 与路径不一致"},400);const previous=getService(parsed.data.id);if(!previous)return c.json({error:"服务不存在"},404);const service={...parsed.data,createdAt:previous.createdAt,updatedAt:now()} as DeploymentService;db.prepare("UPDATE deployment_services SET definition=?,updated_at=? WHERE id=?").run(JSON.stringify(service),service.updatedAt,service.id);return c.json({service});});
deploymentRoutes.delete("/deployments/services/:id",c=>{const result=db.prepare("UPDATE deployment_services SET deleted=1,updated_at=? WHERE id=? AND deleted=0").run(now(),c.req.param("id"));return Number(result.changes)?c.json({ok:true}):c.json({error:"服务不存在"},404);});
const planSchema=z.object({serviceId:z.string().min(1),type:z.enum(["bug","requirement"]),sourceId:z.string().trim().min(1).max(200),environment:environmentSchema,branch:z.string().trim().max(200).optional(),commitSha:z.string().trim().max(100).optional()});
deploymentRoutes.post("/deployments/plans",async c=>{const parsed=planSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"部署计划参数无效",details:parsed.error.flatten()},400);const service=getService(parsed.data.serviceId);if(!service||!service.enabled)return c.json({error:"服务不存在或已停用"},404);const target=service.environments[parsed.data.environment];if(!target||target.enabled===false||!target.pipelineId||!target.branch)return c.json({error:"目标环境未配置可用流水线或绑定分支"},400);const branch=target.branch;if(!branch)return c.json({error:"该环境未绑定部署分支"},400);const idempotencyKey=id();const payload=buildDeploymentPayload({service,type:parsed.data.type,sourceId:parsed.data.sourceId,environment:parsed.data.environment,branch,commitSha:parsed.data.commitSha,idempotencyKey});return c.json({valid:true,plan:{...payload,requiresApproval:/prod/i.test(parsed.data.environment),status:/prod/i.test(parsed.data.environment)?"awaiting_approval":"ready"}});});
deploymentRoutes.get("/deployments/runs",c=>{const userId=currentUserId(c);const rows=db.prepare("SELECT * FROM deployment_runs WHERE user_id=? ORDER BY created_at DESC LIMIT 100").all(userId) as any[];return c.json({runs:rows.map(({request_json,response_json,...r})=>({...r,request:JSON.parse(request_json),response:response_json?JSON.parse(response_json):null,event_count:Number((db.prepare("SELECT COUNT(*) AS count FROM deployment_run_events WHERE run_id=?").get(r.id) as {count:number}).count)}))});});
deploymentRoutes.post("/deployments/runs",async c=>{const parsed=planSchema.extend({idempotencyKey:z.string().trim().min(8).max(200).optional()}).safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"部署任务参数无效",details:parsed.error.flatten()},400);const service=getService(parsed.data.serviceId);if(!service||!service.enabled)return c.json({error:"服务不存在或已停用"},404);const target=service.environments[parsed.data.environment];if(!target||target.enabled===false||!target.pipelineId)return c.json({error:"目标环境未配置可用流水线"},400);const branch=target.branch;if(!branch)return c.json({error:"该环境未绑定部署分支"},400);const userId=currentUserId(c),key=parsed.data.idempotencyKey??id(),scopedKey=userId+":"+key;const duplicate=db.prepare("SELECT * FROM deployment_runs WHERE idempotency_key=? AND user_id=?").get(scopedKey,userId) as any;if(duplicate)return c.json({run:duplicate,reused:true});const runId=id(),ts=now(),payload=buildDeploymentPayload({service,type:parsed.data.type,sourceId:parsed.data.sourceId,environment:parsed.data.environment,branch,commitSha:parsed.data.commitSha,idempotencyKey:key});const requiresApproval=/prod/i.test(parsed.data.environment);const status=requiresApproval?"awaiting_approval":"planned";db.prepare("INSERT INTO deployment_runs(id,idempotency_key,user_id,service_id,source_type,source_id,environment,branch,pipeline_id,status,request_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run(runId,scopedKey,userId,service.id,parsed.data.type,parsed.data.sourceId,parsed.data.environment,branch,target.pipelineId,status,JSON.stringify(payload),ts,ts);recordDeploymentEvent(runId,"deployment.created",{status,environment:parsed.data.environment,serviceId:service.id,branch,pipelineId:target.pipelineId});if(status==="awaiting_approval")return c.json({run:{id:runId,status,request:payload,created_at:ts},message:"生产环境部署需要人工审批"},201);try{const result=await executeRun(runId);return c.json({run:{id:runId,status:result.status,externalRunId:result.external_run_id,request:payload},response:result.response_json?JSON.parse(result.response_json):null},201);}catch(e){return c.json({run:{id:runId,status:"failed"},error:e instanceof Error?e.message:"部署触发失败"},502);}});
deploymentRoutes.post("/deployments/runs/:id/approval",async c=>{const userId=currentUserId(c),body=z.object({approved:z.boolean(),reason:z.string().max(1000).optional()}).safeParse(await c.req.json().catch(()=>null));if(!body.success)return c.json({error:"审批参数无效"},400);const run=db.prepare("SELECT * FROM deployment_runs WHERE id=? AND user_id=?").get(c.req.param("id"),userId) as any;if(!run)return c.json({error:"部署任务不存在"},404);if(run.status!=="awaiting_approval")return c.json({error:"部署任务当前不在待审批状态"},409);if(!body.data.approved){db.prepare("UPDATE deployment_runs SET status='rejected',approval_reason=?,updated_at=? WHERE id=? AND user_id=?").run(body.data.reason??"人工拒绝",now(),run.id,userId);recordDeploymentEvent(run.id,"deployment.approval.rejected",{reason:body.data.reason??"人工拒绝"});return c.json({ok:true,status:"rejected"});}db.prepare("UPDATE deployment_runs SET status='planned',approved_at=?,approval_reason=?,updated_at=? WHERE id=? AND user_id=?").run(now(),body.data.reason??null,now(),run.id,userId);recordDeploymentEvent(run.id,"deployment.approval.approved",{reason:body.data.reason??null});try{const result=await executeRun(run.id);return c.json({ok:true,status:result.status,externalRunId:result.external_run_id});}catch(e){return c.json({error:e instanceof Error?e.message:"部署触发失败",status:"failed"},502);}});
deploymentRoutes.get("/deployments/runs/:id",c=>{const run=db.prepare("SELECT * FROM deployment_runs WHERE id=? AND user_id=?").get(c.req.param("id"),currentUserId(c)) as any;if(!run)return c.json({error:"部署任务不存在"},404);const events=db.prepare("SELECT id,type,payload,created_at AS createdAt FROM deployment_run_events WHERE run_id=? ORDER BY created_at,id").all(run.id) as Array<{id:string;type:string;payload:string;createdAt:string}>;return c.json({run:{...run,request:JSON.parse(run.request_json),response:run.response_json?JSON.parse(run.response_json):null},events:events.map(event=>({...event,payload:JSON.parse(event.payload)}))});});

deploymentRoutes.post("/deployments/runs/:id/refresh",async c=>{const userId=currentUserId(c),run=db.prepare("SELECT * FROM deployment_runs WHERE id=? AND user_id=?").get(c.req.param("id"),userId) as any;if(!run)return c.json({error:"部署任务不存在"},404);if(!run.external_run_id)return c.json({error:"企业流水线尚未返回外部任务 ID"},409);let config:RestConfig;try{config=runtimeConfig();}catch(e){return c.json({error:e instanceof Error?e.message:"部署环境配置缺失"},400);}try{const path=safePath(config.statusPath,{runId:String(run.external_run_id),pipelineId:String(run.pipeline_id)});const headers:Record<string,string>={[config.authHeader]:config.authPrefix+config.token};if(config.adapter==="columbus"&&config.appKey)headers["o-AppKey"]=config.appKey;const response=await fetch(new URL(path,config.baseUrl),{method:"GET",redirect:"manual",headers,signal:AbortSignal.timeout(15_000)});const raw=await response.text();let data:any;try{data=raw?JSON.parse(raw):{};}catch{data={raw:raw.slice(0,4000)};}if(response.status>=300&&response.status<400)throw Error("部署 API 不允许重定向");if(!response.ok)throw Error("部署状态 API 返回 "+response.status+": "+String(data.message??data.error??raw).slice(0,1000));const external=String(data.status??data.state??data.data?.status??data.data?.state??data.data?.workflowStatus??"").toLowerCase();const columbusStatus=config.adapter==="columbus"?mapColumbusWorkflowStatus(data):undefined;const mapped=columbusStatus==="failed"||["failed","error","cancelled","canceled"].includes(external)?"failed":columbusStatus==="completed"||["success","succeeded","completed","finished"].includes(external)?"completed":run.status==="submitted"?"running":run.status;db.prepare("UPDATE deployment_runs SET status=?,response_json=?,error=?,updated_at=? WHERE id=? AND user_id=?").run(mapped,JSON.stringify(data).slice(0,10000),mapped==="failed"?String(data.message??data.error??"企业流水线执行失败").slice(0,2000):null,now(),run.id,userId);recordDeploymentEvent(run.id,"deployment.status.refreshed",{status:mapped,externalStatus:external,response:data});return c.json({runId:run.id,status:mapped,externalStatus:external,response:data});}catch(e){return c.json({error:e instanceof Error?e.message:"查询流水线状态失败"},502);}});


deploymentRoutes.get("/deployments/overview",c=>{
 const userId=currentUserId(c);
 const byStatus=db.prepare("SELECT status,COUNT(*) AS count FROM deployment_runs WHERE user_id=? GROUP BY status").all(userId) as Array<{status:string;count:number}>;
 const runs=db.prepare("SELECT id,service_id,source_type,source_id,environment,branch,pipeline_id,status,external_run_id,error,created_at,updated_at FROM deployment_runs WHERE user_id=? ORDER BY created_at DESC LIMIT 20").all(userId);
 return c.json({generatedAt:now(),total:Number((db.prepare("SELECT COUNT(*) AS count FROM deployment_runs WHERE user_id=?").get(userId) as {count:number}).count),byStatus,recentRuns:runs});
});
deploymentRoutes.post("/deployments/runs/refresh-active",async c=>{
 const userId=currentUserId(c);
 const rows=db.prepare("SELECT id FROM deployment_runs WHERE user_id=? AND status IN ('submitted','running') AND external_run_id IS NOT NULL ORDER BY updated_at LIMIT 25").all(userId) as Array<{id:string}>;
 const results:Array<{runId:string;status:string;error?:string}>=[];
 for(const row of rows){
  try{const signature=createHmac("sha256",process.env.SESSION_SECRET??"").update(userId).digest("hex");const response=await deploymentRoutes.request("/deployments/runs/"+encodeURIComponent(row.id)+"/refresh",{method:"POST",headers:{Cookie:"aether_session="+userId+"."+signature}});const data=await response.json() as any;results.push({runId:row.id,status:String(data.status??(response.ok?"unknown":"error")),...(!response.ok?{error:String(data.error??response.status)}:{})});}
  catch(error){results.push({runId:row.id,status:"refresh_error",error:error instanceof Error?error.message:String(error)});}
 }
 return c.json({checked:results.length,results});
});
export async function executeWorkflowDeployment(input:{userId:string;planFrom:string;outputs:Record<string,unknown>;timeoutMs?:number;signal?:AbortSignal;onEvent?:(event:Record<string,unknown>)=>void}){
 const source=input.outputs[input.planFrom] as any;
 const raw=typeof source==="string"?source:typeof source?.content==="string"?source.content:typeof source?.output==="string"?source.output:"";
 let plan:any;
 try{const normalized=String(raw).trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"");plan=JSON.parse(normalized);}catch{throw Error("部署计划解析失败：上游 Agent 必须输出 JSON，包含 deployments 数组");}
 const targets=Array.isArray(plan)?plan:plan?.deployments;
 if(!Array.isArray(targets)||!targets.length)throw Error("部署计划缺少非空 deployments 数组");
 if(targets.length>20)throw Error("单个 Workflow 最多允许部署 20 个服务环境");
 const results:any[]=[];
 for(const [index,target] of targets.entries()){
  if(input.signal?.aborted)throw new DOMException("Workflow execution stopped","AbortError");
  const parsed=planSchema.safeParse(target);
  if(!parsed.success)throw Error("第 "+(index+1)+" 个部署目标无效："+parsed.error.issues.map(x=>x.message).join("；"));
  const service=getService(parsed.data.serviceId);
  if(!service||!service.enabled)throw Error("部署服务不存在或已停用："+parsed.data.serviceId);
  const binding=service.environments[parsed.data.environment];
  if(!binding||binding.enabled===false||!binding.pipelineId||!binding.branch)throw Error("服务 "+service.name+" 的环境 "+parsed.data.environment+" 未绑定可用流水线/分支");
  if(/prod/i.test(parsed.data.environment))throw Error("部署目标 "+service.name+"/"+parsed.data.environment+" 需要人工审批；Workflow 在部署节点停止，不能自动跳过生产审批");
  const key="workflow-"+id(),runId=id(),ts=now();
  const payload=buildDeploymentPayload({service,type:parsed.data.type,sourceId:parsed.data.sourceId,environment:parsed.data.environment,branch:binding.branch,commitSha:parsed.data.commitSha,idempotencyKey:key});
  db.prepare("INSERT INTO deployment_runs(id,idempotency_key,user_id,service_id,source_type,source_id,environment,branch,pipeline_id,status,request_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run(runId,input.userId+":"+key,input.userId,service.id,parsed.data.type,parsed.data.sourceId,parsed.data.environment,binding.branch,binding.pipelineId,"planned",JSON.stringify(payload),ts,ts);recordDeploymentEvent(runId,"deployment.created",{status:"planned",environment:parsed.data.environment,serviceId:service.id,branch:binding.branch,pipelineId:binding.pipelineId,source:"workflow"});
  const submitted=await executeRun(runId);
  input.onEvent?.({type:"deployment.submitted",runId,externalRunId:submitted.external_run_id,serviceId:service.id,serviceName:service.name,environment:parsed.data.environment,pipelineId:binding.pipelineId});
  const deadline=Date.now()+(input.timeoutMs??1800000);
  let status="running",lastResponse:any=null;
  while(Date.now()<deadline){
   if(input.signal?.aborted)throw new DOMException("Workflow execution stopped","AbortError");
   const current=db.prepare("SELECT * FROM deployment_runs WHERE id=?").get(runId) as any;
   if(current?.status==="failed")throw Error("部署触发失败："+String(current.error??"未知错误"));
   const config=runtimeConfig();
   const path=safePath(config.statusPath,{runId:String(current.external_run_id)});
   const headers:Record<string,string>={[config.authHeader]:config.authPrefix+config.token,"o-AppKey":config.appKey};
   const response=await fetch(new URL(path,config.baseUrl),{method:"GET",redirect:"manual",headers,signal:AbortSignal.timeout(15000)});
   const rawBody=await response.text();let data:any;try{data=rawBody?JSON.parse(rawBody):{};}catch{throw Error("Columbus 状态接口返回非 JSON");}
   if(response.status>=300&&response.status<400)throw Error("部署状态 API 不允许重定向");
   if(!response.ok||data.success!==true)throw Error("Columbus 状态查询失败："+String(data.msg??data.message??response.status));
   lastResponse=data;status=mapColumbusWorkflowStatus(data);
   db.prepare("UPDATE deployment_runs SET status=?,response_json=?,error=?,updated_at=? WHERE id=?").run(status,JSON.stringify(data).slice(0,10000),status==="failed"?"Columbus 流水线执行失败":null,now(),runId);recordDeploymentEvent(runId,"deployment.status.refreshed",{status,workflowStatus:data.data?.workflowStatus,response:data});
   input.onEvent?.({type:"deployment.status",runId,externalRunId:current.external_run_id,status,workflowStatus:data.data?.workflowStatus});
   if(status==="completed")break;
   if(status==="failed")throw Error("部署失败："+String(data.msg??data.message??"请查看 Columbus 阶段/任务状态"));
   await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,10000);input.signal?.addEventListener("abort",()=>{clearTimeout(timer);reject(new DOMException("Workflow execution stopped","AbortError"));},{once:true});});
  }
  if(status!=="completed")throw Error("部署等待超时，流水线仍未结束；部署记录已保留，可在部署历史中继续刷新");
  results.push({runId,externalRunId:submitted.external_run_id,serviceId:service.id,serviceName:service.name,environment:parsed.data.environment,status,response:lastResponse});
 }
 return {status:"completed",deployments:results};
}

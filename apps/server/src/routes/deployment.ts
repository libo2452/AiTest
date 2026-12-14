import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { db, id, now } from "../storage/database.js";

type Environment = "test" | "staging" | "production";
type DeploymentService = {
  id:string; name:string; psaId:string; repositoryUrl:string; defaultBranch:string;
  environments:Partial<Record<Environment,{pipelineId:string;branch?:string;enabled?:boolean}>>;
  enabled:boolean; createdAt:string; updatedAt:string;
};
type RestConfig = { baseUrl:string; token:string; authHeader:string; authPrefix:string; triggerPath:string; statusPath:string };
const credentialKey="deployment_rest_credentials";
const environmentSchema=z.enum(["test","staging","production"]);
const serviceSchema=z.object({
  id:z.string().trim().min(2).max(80).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
  name:z.string().trim().min(1).max(120),
  psaId:z.string().trim().min(1).max(120),
  repositoryUrl:z.string().url().max(1000),
  defaultBranch:z.string().trim().min(1).max(200),
  environments:z.record(environmentSchema,z.object({pipelineId:z.string().trim().min(1).max(200),branch:z.string().trim().max(200).optional(),enabled:z.boolean().optional()})).default({}),
  enabled:z.boolean().default(true)
});
const configSchema=z.object({
  baseUrl:z.string().url().max(1000), token:z.string().min(1).max(4000),
  authHeader:z.string().trim().min(1).max(100).default("Authorization"),
  authPrefix:z.string().max(100).default("Bearer "),
  triggerPath:z.string().trim().startsWith("/").max(500).default("/pipelines/{pipelineId}/runs"),
  statusPath:z.string().trim().startsWith("/").max(500).default("/runs/{runId}")
});
function encryptionKey(){const secret=process.env.CHANNEL_CREDENTIALS_KEY;if(!secret||secret.length<24)throw Error("请配置至少 24 个字符的 CHANNEL_CREDENTIALS_KEY");return createHash("sha256").update(secret).digest();}
function saveConfig(config:RestConfig){const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",encryptionKey(),iv);const encrypted=Buffer.concat([cipher.update(JSON.stringify(config),"utf8"),cipher.final()]);db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(credentialKey,Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString("base64"),now());}
function loadConfig():RestConfig|undefined{const row=db.prepare("SELECT value FROM app_settings WHERE key=?").get(credentialKey) as {value:string}|undefined;if(!row)return;const data=Buffer.from(row.value,"base64");if(data.length<29)throw Error("部署 API 凭据损坏");const decipher=createDecipheriv("aes-256-gcm",encryptionKey(),data.subarray(0,12));decipher.setAuthTag(data.subarray(12,28));return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString("utf8")) as RestConfig;}
function publicConfig(){const c=loadConfig();return{configured:Boolean(c),baseUrl:c?.baseUrl??"",authHeader:c?.authHeader??"Authorization",authPrefix:c?.authPrefix??"Bearer ",triggerPath:c?.triggerPath??"/pipelines/{pipelineId}/runs",statusPath:c?.statusPath??"/runs/{runId}",tokenConfigured:Boolean(c?.token)};}
function serviceRow(row:any):DeploymentService{return JSON.parse(row.definition) as DeploymentService;}
function listServices(){return (db.prepare("SELECT definition FROM deployment_services WHERE deleted=0 ORDER BY name").all() as any[]).map(x=>JSON.parse(x.definition) as DeploymentService);}
function getService(serviceId:string){const row=db.prepare("SELECT definition FROM deployment_services WHERE id=? AND deleted=0").get(serviceId) as {definition:string}|undefined;return row?JSON.parse(row.definition) as DeploymentService:undefined;}
function safePath(path:string,values:Record<string,string>){return path.replace(/\{([a-zA-Z]+)\}/g,(_,key:string)=>{if(!values[key])throw Error("部署 API 路径缺少参数："+key);return encodeURIComponent(values[key]);});}
export function buildDeploymentPayload(input:{service:DeploymentService;type:"bug"|"requirement";sourceId:string;environment:Environment;branch:string;commitSha?:string;idempotencyKey:string}){
 return {idempotencyKey:input.idempotencyKey,sourceType:input.type,sourceId:input.sourceId,serviceId:input.service.id,serviceName:input.service.name,psaId:input.service.psaId,repositoryUrl:input.service.repositoryUrl,branch:input.branch,commitSha:input.commitSha??null,environment:input.environment,pipelineId:input.service.environments[input.environment]?.pipelineId};
}
async function triggerRun(run:any, config:RestConfig){
 const payload=JSON.parse(run.request_json) as Record<string,unknown>;
 const pipelineId=String(payload.pipelineId??"");
 const path=safePath(config.triggerPath,{pipelineId});
 const response=await fetch(new URL(path,config.baseUrl),{method:"POST",redirect:"manual",headers:{"Content-Type":"application/json",[config.authHeader]:config.authPrefix+config.token,"Idempotency-Key":String(payload.idempotencyKey)},body:JSON.stringify(payload),signal:AbortSignal.timeout(20_000)});
 const raw=await response.text();let data:any;try{data=raw?JSON.parse(raw):{};}catch{data={raw:raw.slice(0,4000)};}
 if(response.status>=300&&response.status<400)throw Error("部署 API 不允许重定向");
 if(!response.ok)throw Error("部署 API 返回 "+response.status+": "+String(data.message??data.error??raw).slice(0,1000));
 const externalRunId=String(data.runId??data.id??data.data?.runId??data.data?.id??"");
 if(!externalRunId)throw Error("部署 API 响应缺少 runId/id，无法跟踪流水线");
 db.prepare("UPDATE deployment_runs SET status='submitted',external_run_id=?,response_json=?,updated_at=? WHERE id=?").run(externalRunId,JSON.stringify(data).slice(0,10000),now(),run.id);
 return {externalRunId,response:data};
}
async function executeRun(runId:string){
 const run=db.prepare("SELECT * FROM deployment_runs WHERE id=?").get(runId) as any;if(!run)throw Error("部署任务不存在");
 if(run.status==="submitted"||run.status==="completed")return run;
 const config=loadConfig();if(!config)throw Error("请先配置企业部署 REST API");
 db.prepare("UPDATE deployment_runs SET status='submitting',updated_at=? WHERE id=?").run(now(),runId);
 try{const result=await triggerRun(run,config);return{...run,status:"submitted",external_run_id:result.externalRunId,response_json:JSON.stringify(result.response)};}
 catch(error){db.prepare("UPDATE deployment_runs SET status='failed',error=?,updated_at=? WHERE id=?").run(error instanceof Error?error.message:String(error),now(),runId);throw error;}
}
export const deploymentRoutes=new Hono();
deploymentRoutes.get("/deployments/config",c=>{try{return c.json(publicConfig());}catch(e){return c.json({error:e instanceof Error?e.message:"配置读取失败"},500);}});
deploymentRoutes.put("/deployments/config",async c=>{const parsed=configSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"部署 API 配置无效",details:parsed.error.flatten()},400);try{const url=new URL(parsed.data.baseUrl);if(url.username||url.password||url.search||url.hash)return c.json({error:"Base URL 不允许包含账号密码、查询参数或 fragment"},400);saveConfig(parsed.data);return c.json({ok:true,...publicConfig()});}catch(e){return c.json({error:e instanceof Error?e.message:"配置保存失败"},400);}});
deploymentRoutes.get("/deployments/services",c=>c.json({services:listServices()}));
deploymentRoutes.post("/deployments/services",async c=>{const parsed=serviceSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"部署服务配置无效",details:parsed.error.flatten()},400);if(getService(parsed.data.id))return c.json({error:"服务 ID 已存在"},409);const ts=now(),service={...parsed.data,createdAt:ts,updatedAt:ts} as DeploymentService;db.prepare("INSERT INTO deployment_services(id,definition,updated_at) VALUES(?,?,?)").run(service.id,JSON.stringify(service),ts);return c.json({service},201);});
deploymentRoutes.put("/deployments/services/:id",async c=>{const parsed=serviceSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"部署服务配置无效",details:parsed.error.flatten()},400);if(parsed.data.id!==c.req.param("id"))return c.json({error:"服务 ID 与路径不一致"},400);const previous=getService(parsed.data.id);if(!previous)return c.json({error:"服务不存在"},404);const service={...parsed.data,createdAt:previous.createdAt,updatedAt:now()} as DeploymentService;db.prepare("UPDATE deployment_services SET definition=?,updated_at=? WHERE id=?").run(JSON.stringify(service),service.updatedAt,service.id);return c.json({service});});
deploymentRoutes.delete("/deployments/services/:id",c=>{const result=db.prepare("UPDATE deployment_services SET deleted=1,updated_at=? WHERE id=? AND deleted=0").run(now(),c.req.param("id"));return Number(result.changes)?c.json({ok:true}):c.json({error:"服务不存在"},404);});
const planSchema=z.object({serviceId:z.string().min(1),type:z.enum(["bug","requirement"]),sourceId:z.string().trim().min(1).max(200),environment:environmentSchema,branch:z.string().trim().max(200).optional(),commitSha:z.string().trim().max(100).optional()});
deploymentRoutes.post("/deployments/plans",async c=>{const parsed=planSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"部署计划参数无效",details:parsed.error.flatten()},400);const service=getService(parsed.data.serviceId);if(!service||!service.enabled)return c.json({error:"服务不存在或已停用"},404);const target=service.environments[parsed.data.environment];if(!target||target.enabled===false||!target.pipelineId)return c.json({error:"目标环境未配置可用流水线"},400);const branch=parsed.data.branch??target.branch??service.defaultBranch;if(!branch)return c.json({error:"未配置部署分支"},400);const idempotencyKey=id();const payload=buildDeploymentPayload({service,type:parsed.data.type,sourceId:parsed.data.sourceId,environment:parsed.data.environment,branch,commitSha:parsed.data.commitSha,idempotencyKey});return c.json({valid:true,plan:{...payload,requiresApproval:parsed.data.environment==="production",status:parsed.data.environment==="production"?"awaiting_approval":"ready"}});});
deploymentRoutes.get("/deployments/runs",c=>{const rows=db.prepare("SELECT * FROM deployment_runs ORDER BY created_at DESC LIMIT 100").all() as any[];return c.json({runs:rows.map(({request_json,response_json,...r})=>({...r,request:JSON.parse(request_json),response:response_json?JSON.parse(response_json):null}))});});
deploymentRoutes.post("/deployments/runs",async c=>{const parsed=planSchema.extend({idempotencyKey:z.string().trim().min(8).max(200).optional()}).safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"部署任务参数无效",details:parsed.error.flatten()},400);const service=getService(parsed.data.serviceId);if(!service||!service.enabled)return c.json({error:"服务不存在或已停用"},404);const target=service.environments[parsed.data.environment];if(!target||target.enabled===false||!target.pipelineId)return c.json({error:"目标环境未配置可用流水线"},400);const branch=parsed.data.branch??target.branch??service.defaultBranch;const key=parsed.data.idempotencyKey??id();const duplicate=db.prepare("SELECT * FROM deployment_runs WHERE idempotency_key=?").get(key) as any;if(duplicate)return c.json({run:duplicate,reused:true});const runId=id(),ts=now(),payload=buildDeploymentPayload({service,type:parsed.data.type,sourceId:parsed.data.sourceId,environment:parsed.data.environment,branch,commitSha:parsed.data.commitSha,idempotencyKey:key});const status=parsed.data.environment==="production"?"awaiting_approval":"planned";db.prepare("INSERT INTO deployment_runs(id,idempotency_key,service_id,source_type,source_id,environment,branch,pipeline_id,status,request_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(runId,key,service.id,parsed.data.type,parsed.data.sourceId,parsed.data.environment,branch,target.pipelineId,status,JSON.stringify(payload),ts,ts);if(status==="awaiting_approval")return c.json({run:{id:runId,status,request:payload,created_at:ts},message:"生产环境部署需要人工审批"},201);try{const result=await executeRun(runId);return c.json({run:{id:runId,status:result.status,externalRunId:result.external_run_id,request:payload},response:result.response_json?JSON.parse(result.response_json):null},201);}catch(e){return c.json({run:{id:runId,status:"failed"},error:e instanceof Error?e.message:"部署触发失败"},502);}});
deploymentRoutes.post("/deployments/runs/:id/approval",async c=>{const body=z.object({approved:z.boolean(),reason:z.string().max(1000).optional()}).safeParse(await c.req.json().catch(()=>null));if(!body.success)return c.json({error:"审批参数无效"},400);const run=db.prepare("SELECT * FROM deployment_runs WHERE id=?").get(c.req.param("id")) as any;if(!run)return c.json({error:"部署任务不存在"},404);if(run.status!=="awaiting_approval")return c.json({error:"部署任务当前不在待审批状态"},409);if(!body.data.approved){db.prepare("UPDATE deployment_runs SET status='rejected',approval_reason=?,updated_at=? WHERE id=?").run(body.data.reason??"人工拒绝",now(),run.id);return c.json({ok:true,status:"rejected"});}db.prepare("UPDATE deployment_runs SET status='planned',approved_at=?,approval_reason=?,updated_at=? WHERE id=?").run(now(),body.data.reason??null,now(),run.id);try{const result=await executeRun(run.id);return c.json({ok:true,status:result.status,externalRunId:result.external_run_id});}catch(e){return c.json({error:e instanceof Error?e.message:"部署触发失败",status:"failed"},502);}});
deploymentRoutes.get("/deployments/runs/:id",c=>{const run=db.prepare("SELECT * FROM deployment_runs WHERE id=?").get(c.req.param("id")) as any;if(!run)return c.json({error:"部署任务不存在"},404);return c.json({run:{...run,request:JSON.parse(run.request_json),response:run.response_json?JSON.parse(run.response_json):null}});});

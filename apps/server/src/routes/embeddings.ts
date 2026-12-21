import { Hono } from "hono";
import { db, id, now } from "../storage/database.js";
import { currentUserId } from "../middleware/auth.js";
import { z } from "zod";
import { embeddingConfig } from "../config/embeddings.js";
import { OpenAIEmbeddingProvider } from "../providers/embeddings.js";
import { rebuildAllVectorIndexes, getActiveCollectionName } from "../vector/vector-index.js";
export const embeddingRoutes = new Hono();
const schema=z.object({provider:z.string().max(100).default("OpenAI Compatible"),baseUrl:z.string().url().max(500),model:z.string().min(1).max(200),apiKey:z.string().max(4000).optional(),chunkSize:z.number().int().min(100).max(8000),chunkOverlap:z.number().int().min(0).max(7999),batchSize:z.number().int().min(1).max(128)}).refine(x=>x.chunkOverlap<x.chunkSize,{message:"chunkOverlap must be smaller than chunkSize"});
embeddingRoutes.get("/embedding-config",c=>c.json({config:embeddingConfig.publicConfig(),activeCollection:getActiveCollectionName()}));
embeddingRoutes.put("/embedding-config",async c=>{const parsed=schema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"向量化配置无效",details:parsed.error.flatten()},400);try{return c.json({config:embeddingConfig.save(parsed.data)});}catch(e){return c.json({error:e instanceof Error?e.message:"保存失败"},400);}});
embeddingRoutes.post("/embedding-config/test",async c=>{const started=Date.now();try{const config=embeddingConfig.get(),vectors=await new OpenAIEmbeddingProvider(config).embed(["Aether Agent embedding connection test"]);return c.json({ok:true,model:config.model,dimension:vectors[0]?.length??0,latencyMs:Date.now()-started});}catch(e){return c.json({ok:false,error:e instanceof Error?e.message:"Embedding connection failed"},502);}});
const activeRebuilds=new Set<string>();
function scheduleRebuild(jobId:string){
 if(activeRebuilds.has(jobId))return;
 activeRebuilds.add(jobId);
 setImmediate(()=>{void (async()=>{
  const stamp=now();db.prepare("UPDATE vector_rebuild_jobs SET status='running',stage='starting',started_at=COALESCE(started_at,?),updated_at=? WHERE id=?").run(stamp,stamp,jobId);
  try{const result=await rebuildAllVectorIndexes(progress=>{db.prepare("UPDATE vector_rebuild_jobs SET stage=?,processed=?,total=?,updated_at=? WHERE id=?").run(progress.stage,progress.processed,progress.total,now(),jobId);});
   db.prepare("UPDATE vector_rebuild_jobs SET status='completed',stage='completed',result_json=?,updated_at=?,finished_at=? WHERE id=?").run(JSON.stringify(result),now(),now(),jobId);
  }catch(error){db.prepare("UPDATE vector_rebuild_jobs SET status='failed',stage='failed',error=?,updated_at=?,finished_at=? WHERE id=?").run(error instanceof Error?error.message:"Vector rebuild failed",now(),now(),jobId);}
  finally{activeRebuilds.delete(jobId);}
 })();});
}
export function recoverVectorRebuildJobs(){
 const stamp=now();db.prepare("UPDATE vector_rebuild_jobs SET status='failed',stage='interrupted',error='服务在重建期间重启；可重新发起全量重建',updated_at=?,finished_at=? WHERE status='running'").run(stamp,stamp);
 const queued=db.prepare("SELECT id FROM vector_rebuild_jobs WHERE status='queued' ORDER BY created_at").all() as Array<{id:string}>;
 for(const job of queued)scheduleRebuild(job.id);
}
embeddingRoutes.post("/vector-index/rebuild",async c=>{
 const parsed=z.object({confirm:z.literal(true)}).safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"请明确确认全量重建"},400);
 const uid=currentUserId(c),jobId=id(),stamp=now();
 const running=db.prepare("SELECT id FROM vector_rebuild_jobs WHERE status IN ('queued','running') LIMIT 1").get() as {id:string}|undefined;
 if(running)return c.json({error:"已有全量向量重建任务正在执行",jobId:running.id},409);
 db.prepare("INSERT INTO vector_rebuild_jobs(id,user_id,status,stage,created_at,updated_at) VALUES(?,?,'queued','queued',?,?)").run(jobId,uid,stamp,stamp);
 scheduleRebuild(jobId);return c.json({ok:true,jobId,status:"queued"},202);
});
embeddingRoutes.get("/vector-index/rebuild/:id",c=>{
 const job=db.prepare("SELECT id,status,stage,processed,total,result_json,error,created_at,updated_at,started_at,finished_at FROM vector_rebuild_jobs WHERE id=? AND user_id=?").get(c.req.param("id"),currentUserId(c)) as any;
 if(!job)return c.json({error:"Vector rebuild job not found"},404);
 return c.json({...job,result:job.result_json?JSON.parse(job.result_json):null});
});
embeddingRoutes.post("/vector-index/rebuild/:id/retry",c=>{
 const uid=currentUserId(c),previous=db.prepare("SELECT status FROM vector_rebuild_jobs WHERE id=? AND user_id=?").get(c.req.param("id"),uid) as {status:string}|undefined;
 if(!previous)return c.json({error:"Vector rebuild job not found"},404);
 if(previous.status!=="failed")return c.json({error:"只有失败的重建任务可以重新执行"},409);
 const running=db.prepare("SELECT id FROM vector_rebuild_jobs WHERE status IN ('queued','running') LIMIT 1").get();
 if(running)return c.json({error:"已有重建任务正在执行"},409);
 const jobId=id(),stamp=now();db.prepare("INSERT INTO vector_rebuild_jobs(id,user_id,status,stage,created_at,updated_at) VALUES(?,?,'queued','queued',?,?)").run(jobId,uid,stamp,stamp);scheduleRebuild(jobId);return c.json({jobId,status:"queued"},202);
});
embeddingRoutes.get("/vector-index/rebuild",c=>{
 const job=db.prepare("SELECT id,status,stage,processed,total,result_json,error,created_at,updated_at,started_at,finished_at FROM vector_rebuild_jobs WHERE user_id=? ORDER BY created_at DESC LIMIT 1").get(currentUserId(c)) as any;
 return c.json({job:job?{...job,result:job.result_json?JSON.parse(job.result_json):null}:null});
});

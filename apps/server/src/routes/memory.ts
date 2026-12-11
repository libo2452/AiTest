import { Hono } from "hono";
import { z } from "zod";
import { db, id, now } from "../storage/database.js";
import { currentUserId } from "../middleware/auth.js";
import { embedTexts } from "../providers/embeddings.js";
import { getVectorStore, withVectorWrite } from "../vector/vector-index.js";
import { remember, update, forget, recall, getWorkingMemory, summarize } from "../memory/engine.js";
export const memoryRoutes = new Hono();
const inputSchema = z.object({ content: z.string().trim().min(1).max(8000), category: z.string().trim().min(1).max(64).default("general") });
async function indexMemory(memory: { id: string; userId: string; content: string; category: string }) {
 await withVectorWrite(async()=>{const [embedding]=await embedTexts([memory.content]);await getVectorStore().upsert("memory",[{id:memory.id,vector:embedding,document:memory.content,metadata:{userId:memory.userId,category:memory.category}}]);});
}
export async function createMemory(input: {userId:string;content:string;category?:string;sourceSessionId?:string}) {
 const memoryId=id(),timestamp=now(),category=input.category??"general";
 db.prepare("INSERT INTO memories(id,user_id,content,category,source_session_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run(memoryId,input.userId,input.content,category,input.sourceSessionId??null,timestamp,timestamp);
 let indexed=false,warning:string|undefined;
 try{await indexMemory({id:memoryId,userId:input.userId,content:input.content,category});indexed=true;}catch(error){warning=error instanceof Error?error.message:"Vector index unavailable";}
 return{id:memoryId,content:input.content,category,created_at:timestamp,updated_at:timestamp,indexed,...(warning?{warning}:{})};
}
memoryRoutes.get("/memories",c=>{const uid=currentUserId(c),q=(c.req.query("q")??"").trim(),category=(c.req.query("category")??"").trim(),limit=Math.min(200,Math.max(1,Number(c.req.query("limit")??100)||100));const rows=db.prepare("SELECT m.*,s.title AS source_session_title FROM memories m LEFT JOIN sessions s ON s.id=m.source_session_id WHERE m.user_id=? AND (?='' OR m.content LIKE '%'||?||'%') AND (?='' OR m.category=?) ORDER BY m.updated_at DESC LIMIT ?").all(uid,q,q,category,category,limit);return c.json({memories:rows,total:rows.length});});
memoryRoutes.get("/memories/:id",c=>{const row=db.prepare("SELECT m.*,s.title AS source_session_title FROM memories m LEFT JOIN sessions s ON s.id=m.source_session_id WHERE m.id=? AND m.user_id=?").get(c.req.param("id"),currentUserId(c));if(!row)return c.json({error:"Memory not found"},404);return c.json({memory:row});});
memoryRoutes.post("/memories",async c=>{const parsed=inputSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"Invalid request",details:parsed.error.flatten()},400);return c.json(await createMemory({userId:currentUserId(c),...parsed.data}),201);});
memoryRoutes.put("/memories/:id",async c=>{const parsed=inputSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"Invalid request",details:parsed.error.flatten()},400);try{return c.json(await update(c.req.param("id"),currentUserId(c),parsed.data));}catch(error){return c.json({error:error instanceof Error?error.message:"Memory not found"},404);}});
memoryRoutes.post("/memories/search",async c=>{const parsed=z.object({query:z.string().trim().min(1).max(2000),limit:z.number().int().min(1).max(20).default(5)}).safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"Invalid request"},400);const uid=currentUserId(c);try{return await withVectorWrite(async()=>{const[embedding]=await embedTexts([parsed.data.query]);return c.json({matches:await getVectorStore().query("memory",embedding,parsed.data.limit,{userId:uid}),mode:"semantic"});});}catch(error){const terms=parsed.data.query.split(/\s+/).filter(x=>x.length>1).slice(0,8),conditions=terms.map(()=>"content LIKE ?").join(" OR ")||"1=1";const rows=db.prepare(`SELECT id,content,category,updated_at FROM memories WHERE user_id=? AND (${conditions}) ORDER BY updated_at DESC LIMIT ?`).all(uid,...terms.map(term=>"%"+term+"%"),parsed.data.limit);return c.json({matches:rows,mode:"keyword",warning:error instanceof Error?error.message:"Vector search unavailable"});}});
memoryRoutes.delete("/memories/:id",async c=>{const ok=await forget(c.req.param("id"),currentUserId(c));return ok?c.json({ok:true}):c.json({error:"Memory not found"},404);});
memoryRoutes.get("/memory/episodes",c=>{const uid=currentUserId(c),limit=Math.min(200,Math.max(1,Number(c.req.query("limit")??100)||100));return c.json({episodes:db.prepare("SELECT e.*,s.title AS source_session_title FROM session_memories e LEFT JOIN sessions s ON s.id=e.session_id WHERE e.user_id=? ORDER BY e.updated_at DESC LIMIT ?").all(uid,limit)});});
memoryRoutes.get("/memory/working/:sessionId",c=>{const value=getWorkingMemory(currentUserId(c),c.req.param("sessionId"));return value?c.json({workingMemory:value}):c.json({error:"Session not found"},404);});
memoryRoutes.post("/memory/summarize/:sessionId",async c=>{try{return c.json({summary:await summarize(currentUserId(c),c.req.param("sessionId"))});}catch(error){return c.json({error:error instanceof Error?error.message:"Summary failed"},404);}});

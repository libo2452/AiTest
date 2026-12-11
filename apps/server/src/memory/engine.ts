import { db, id, now } from "../storage/database.js";
import { embedTexts } from "../providers/embeddings.js";
import { getVectorStore, withVectorWrite } from "../vector/vector-index.js";

async function index(kind: "memory" | "episode", id: string, userId: string, content: string, metadata: Record<string,string> = {}) {
  await withVectorWrite(async () => {
    const [vector] = await embedTexts([content]);
    await getVectorStore().upsert(kind, [{ id, vector: vector!, document: content, metadata: { userId, ...metadata } }]);
  });
}
export async function remember(input: {userId:string;content:string;category?:string;sourceSessionId?:string}) {
  const content=input.content.trim(), category=input.category??"general";
  if(!content) throw new Error("Memory content cannot be empty");
  const duplicate=db.prepare("SELECT id FROM memories WHERE user_id=? AND lower(trim(content))=lower(trim(?)) LIMIT 1").get(input.userId,content) as {id:string}|undefined;
  if(duplicate) return update(duplicate.id,input.userId,{content,category});
  const memoryId=id(),ts=now();
  db.prepare("INSERT INTO memories(id,user_id,content,category,source_session_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run(memoryId,input.userId,content,category,input.sourceSessionId??null,ts,ts);
  let indexed=false,warning:string|undefined;
  try{await index("memory",memoryId,input.userId,content,{category});indexed=true;}catch(e){warning=e instanceof Error?e.message:"Vector index unavailable";}
  return{id:memoryId,content,category,created_at:ts,updated_at:ts,indexed,...(warning?{warning}:{})};
}
export async function update(memoryId:string,userId:string,input:{content:string;category?:string}) {
  const content=input.content.trim(),category=input.category??"general";
  if(!db.prepare("SELECT id FROM memories WHERE id=? AND user_id=?").get(memoryId,userId))throw new Error("Memory not found");
  const ts=now();db.prepare("UPDATE memories SET content=?,category=?,updated_at=? WHERE id=? AND user_id=?").run(content,category,ts,memoryId,userId);
  let indexed=false,warning:string|undefined;try{await index("memory",memoryId,userId,content,{category});indexed=true;}catch(e){warning=e instanceof Error?e.message:"Vector index unavailable";}
  return{id:memoryId,content,category,updated_at:ts,indexed,...(warning?{warning}:{})};
}
export async function forget(memoryId:string,userId:string) {
  if(!db.prepare("SELECT id FROM memories WHERE id=? AND user_id=?").get(memoryId,userId))return false;
  await withVectorWrite(async()=>{await getVectorStore().delete("memory",[memoryId]);db.prepare("DELETE FROM memories WHERE id=? AND user_id=?").run(memoryId,userId);});return true;
}
export async function recall(userId:string,query:string,limit=5) {
  try{return await withVectorWrite(async()=>{const[v]=await embedTexts([query]);const store=getVectorStore();const[m,e]=await Promise.all([store.query("memory",v!,limit,{userId}),store.query("episode",v!,limit,{userId})]);return [...m.map(x=>({...x,kind:"semantic"})),...e.map(x=>({...x,kind:"episodic"}))].sort((a,b)=>(a.distance??0)-(b.distance??0)).slice(0,limit);});}
  catch(error){const terms=query.split(/\s+/).filter(x=>x.length>1).slice(0,8);if(!terms.length)return[];const where=terms.map(()=>"content LIKE ?").join(" OR "),args=terms.map(x=>"%"+x+"%");const a=db.prepare(`SELECT id,content,category FROM memories WHERE user_id=? AND (${where}) ORDER BY updated_at DESC LIMIT ?`).all(userId,...args,limit) as any[];const b=db.prepare(`SELECT id,summary AS content,session_id FROM session_memories WHERE user_id=? AND (${where.replaceAll("content","summary")}) ORDER BY updated_at DESC LIMIT ?`).all(userId,...args,limit) as any[];return [...a.map(x=>({...x,kind:"semantic"})),...b.map(x=>({...x,kind:"episodic"}))].slice(0,limit);}
}
export function getWorkingMemory(userId:string,sessionId:string) {
  if(!db.prepare("SELECT id FROM sessions WHERE id=? AND user_id=?").get(sessionId,userId))return null;
  const row=db.prepare("SELECT content,updated_at FROM working_memories WHERE session_id=? AND user_id=?").get(sessionId,userId) as {content:string;updated_at:string}|undefined;
  return {sessionId,state:row?JSON.parse(row.content):{},updatedAt:row?.updated_at??null};
}
export function updateWorkingMemory(userId:string,sessionId:string,patch:Record<string,unknown>) {
  if(!db.prepare("SELECT id FROM sessions WHERE id=? AND user_id=?").get(sessionId,userId))throw new Error("Session not found");
  const old=db.prepare("SELECT content FROM working_memories WHERE session_id=? AND user_id=?").get(sessionId,userId) as {content:string}|undefined;
  const state={...(old?JSON.parse(old.content):{}),...patch},ts=now();
  db.prepare("INSERT INTO working_memories(session_id,user_id,content,updated_at) VALUES(?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at").run(sessionId,userId,JSON.stringify(state),ts);
  return{sessionId,state,updatedAt:ts};
}
export async function summarize(userId:string,sessionId:string) {
  const session=db.prepare("SELECT id,title FROM sessions WHERE id=? AND user_id=?").get(sessionId,userId) as {id:string;title:string}|undefined;if(!session)throw new Error("Session not found");
  const rows=db.prepare("SELECT role,content FROM messages WHERE session_id=? ORDER BY created_at DESC LIMIT 40").all(sessionId) as Array<{role:string;content:string}>;
  const ordered=rows.reverse(),users=ordered.filter(x=>x.role==="user").map(x=>x.content.trim()).filter(Boolean),assistants=ordered.filter(x=>x.role==="assistant").map(x=>x.content.trim()).filter(Boolean);
  const unique=(xs:string[],n:number)=>[...new Set(xs)].slice(-n).map(x=>x.length>500?x.slice(0,500)+"…":x);
  const summary=["会话："+session.title,users.length?"用户目标与问题：\n"+unique(users,8).map(x=>"- "+x).join("\n"):"",assistants.length?"处理结论与结果：\n"+unique(assistants,5).map(x=>"- "+x).join("\n"):""].filter(Boolean).join("\n\n").slice(0,6000);
  if(!summary)return null;const ts=now(),newId=id();
  db.prepare("INSERT INTO session_memories(id,user_id,session_id,summary,created_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET summary=excluded.summary,updated_at=excluded.updated_at").run(newId,userId,sessionId,summary,ts,ts);
  const saved=db.prepare("SELECT id,summary,created_at,updated_at FROM session_memories WHERE session_id=?").get(sessionId) as {id:string;summary:string;created_at:string;updated_at:string};
  let indexed=false,warning:string|undefined;try{await index("episode",saved.id,userId,summary,{sessionId});indexed=true;}catch(e){warning=e instanceof Error?e.message:"Vector index unavailable";}
  updateWorkingMemory(userId,sessionId,{currentGoal:users.at(-1)??"",latestOutcome:assistants.at(-1)?.slice(0,800)??"",messageCount:ordered.length,lastUpdated:ts});
  return{...saved,indexed,...(warning?{warning}:{})};
}
export async function completeMemoryTurn(userId:string,sessionId:string,userMessage:string,assistantMessage:string) {
  updateWorkingMemory(userId,sessionId,{currentGoal:userMessage.slice(0,1000),latestOutcome:assistantMessage.slice(0,1000),lastUpdated:now()});
  return summarize(userId,sessionId);
}

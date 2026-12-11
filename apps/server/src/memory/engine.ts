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
  const previous=db.prepare("SELECT content,category,importance,expires_at FROM memories WHERE id=? AND user_id=?").get(memoryId,userId) as {content:string;category:string;importance:number;expires_at:string|null};
  db.prepare("INSERT INTO memory_versions(id,memory_id,user_id,content,category,importance,expires_at,changed_at,change_type) VALUES(?,?,?,?,?,?,?,?,?)").run(id(),memoryId,userId,previous.content,previous.category,previous.importance,previous.expires_at,now(),"updated");
  const ts=now();db.prepare("UPDATE memories SET content=?,category=?,updated_at=? WHERE id=? AND user_id=?").run(content,category,ts,memoryId,userId);
  let indexed=false,warning:string|undefined;try{await index("memory",memoryId,userId,content,{category});indexed=true;}catch(e){warning=e instanceof Error?e.message:"Vector index unavailable";}
  return{id:memoryId,content,category,updated_at:ts,indexed,...(warning?{warning}:{})};
}
export async function forget(memoryId:string,userId:string) {
  if(!db.prepare("SELECT id FROM memories WHERE id=? AND user_id=?").get(memoryId,userId))return false;
  await withVectorWrite(async()=>{await getVectorStore().delete("memory",[memoryId]);db.prepare("DELETE FROM memories WHERE id=? AND user_id=?").run(memoryId,userId);});return true;
}
export async function recall(userId:string,query:string,limit=5) {
  try{return await withVectorWrite(async()=>{const[v]=await embedTexts([query]);const store=getVectorStore();const[m,e]=await Promise.all([store.query("memory",v!,limit*3,{userId}),store.query("episode",v!,limit,{userId})]);const active=db.prepare("SELECT id,importance FROM memories WHERE user_id=? AND archived_at IS NULL AND (expires_at IS NULL OR expires_at>?)").all(userId,now()) as Array<{id:string;importance:number}>;const weights=new Map(active.map(x=>[x.id,x.importance]));const semantic=m.filter(x=>weights.has(x.id)).map(x=>({...x,kind:"semantic",importance:weights.get(x.id),rankScore:(x.distance??0)-((weights.get(x.id)??3)-3)*0.035}));return [...semantic,...e.map(x=>({...x,kind:"episodic",rankScore:x.distance??0}))].sort((a,b)=>a.rankScore-b.rankScore).slice(0,limit);});}
  catch(error){const terms=query.split(/\s+/).filter(x=>x.length>1).slice(0,8);if(!terms.length)return[];const where=terms.map(()=>"content LIKE ?").join(" OR "),args=terms.map(x=>"%"+x+"%");const a=db.prepare(`SELECT id,content,category FROM memories WHERE user_id=? AND archived_at IS NULL AND (expires_at IS NULL OR expires_at>?) AND (${where}) ORDER BY importance DESC,updated_at DESC LIMIT ?`).all(userId,now(),...args,limit) as any[];const b=db.prepare(`SELECT id,summary AS content,session_id FROM session_memories WHERE user_id=? AND (${where.replaceAll("content","summary")}) ORDER BY updated_at DESC LIMIT ?`).all(userId,...args,limit) as any[];return [...a.map(x=>({...x,kind:"semantic"})),...b.map(x=>({...x,kind:"episodic"}))].slice(0,limit);}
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
  const summary=await summarize(userId,sessionId);
  const explicit=/记住|记下来|记一下|写入记忆|保存到记忆/.test(userMessage);
  const suggestions=explicit?[]:proposeMemoryCandidates(userId,sessionId,userMessage);
  return { ...summary, suggestions };
}

type MemoryCandidate = { content: string; category: string };
function normalizeMemory(value: string) { return value.toLowerCase().replace(/[\\s\\p{P}\\p{S}，。！？；：、“”‘’（）【】《》]/gu, ""); }
function categoryForMemory(value: string) {
  if (/(喜欢|偏好|prefer|preference|习惯|always|默认)/i.test(value)) return "preference";
  if (/(项目|project|架构|技术栈|采用|使用|数据库|框架|语言|typescript|java|node)/i.test(value)) return "project";
  if (/(我是|我在|负责|职业|工作|role|work)/i.test(value)) return "profile";
  return "general";
}
export function extractMemoryCandidates(message: string): MemoryCandidate[] {
  const patterns = [
    /(?:我(?:目前|现在|主要|通常|一般|长期)?(?:偏好|喜欢|习惯|倾向于)|我的(?:偏好|习惯|工作方式|技术栈|职业是)|我主要使用|我长期使用|以后(?:请|都|默认|优先)|默认(?:使用|采用|选择)|本项目(?:使用|采用|基于|约定|要求)|这个项目(?:使用|采用|基于)|我们(?:决定|约定|统一使用|采用)|I prefer|I usually use|I work with|my role is|our project uses|we decided|please always)/i
  ];
  const parts = message.split(/(?<=[。！？.!?；;])\s*|\n+/).map(x => x.trim()).filter(Boolean);
  const candidates: MemoryCandidate[] = [];
  for (const part of parts) {
    if (part.length < 8 || part.length > 700 || !patterns.some(pattern => pattern.test(part))) continue;
    const content = part.replace(/^[\\s>*#-]+/, "").trim();
    if (!content || normalizeMemory(content).length < 6) continue;
    if (!candidates.some(x => normalizeMemory(x.content) === normalizeMemory(content))) candidates.push({ content, category: categoryForMemory(content) });
  }
  return candidates.slice(0, 4);
}
function possibleDuplicate(userId: string, content: string, category: string) {
  const rows = db.prepare("SELECT id,content FROM memories WHERE user_id=? AND category=? ORDER BY updated_at DESC LIMIT 100").all(userId,category) as Array<{id:string;content:string}>;
  const target = normalizeMemory(content);
  if (!target) return null;
  const grams = (value:string) => new Set(Array.from({length:Math.max(0,value.length-2)},(_,i)=>value.slice(i,i+3)));
  const targetGrams=grams(target);
  let best:{id:string;score:number}|null=null;
  for(const row of rows){
    const candidate=normalizeMemory(row.content);
    if(candidate===target)return row.id;
    const other=grams(candidate);
    if(!targetGrams.size||!other.size)continue;
    let overlap=0;for(const gram of targetGrams)if(other.has(gram))overlap++;
    const score=overlap/(targetGrams.size+other.size-overlap);
    if(score>=0.58&&(!best||score>best.score))best={id:row.id,score};
  }
  return best?.id??null;
}
export function proposeMemoryCandidates(userId:string,sessionId:string,message:string) {
  const candidates=extractMemoryCandidates(message),ts=now(),created:any[]=[];
  for(const candidate of candidates){
    const normalized=normalizeMemory(candidate.content);
    const existing=db.prepare("SELECT id FROM memory_suggestions WHERE user_id=? AND status='pending'").all(userId) as Array<{id:string}>;
    const pending=existing.some(row=>{
      const found=db.prepare("SELECT content FROM memory_suggestions WHERE id=?").get(row.id) as {content:string}|undefined;
      return !!found&&normalizeMemory(found.content)===normalized;
    });
    if(pending)continue;
    const suggestionId=id(),duplicateMemoryId=possibleDuplicate(userId,candidate.content,candidate.category);
    db.prepare("INSERT INTO memory_suggestions(id,user_id,session_id,content,category,status,duplicate_memory_id,created_at) VALUES(?,?,?,?,?,'pending',?,?)")
      .run(suggestionId,userId,sessionId,candidate.content,candidate.category,duplicateMemoryId,ts);
    created.push({id:suggestionId,...candidate,duplicate_memory_id:duplicateMemoryId,created_at:ts});
  }
  return created;
}
export function listMemorySuggestions(userId:string,limit=100) {
  return db.prepare("SELECT s.*,m.content AS existing_memory_content FROM memory_suggestions s LEFT JOIN memories m ON m.id=s.duplicate_memory_id AND m.user_id=s.user_id WHERE s.user_id=? AND s.status='pending' ORDER BY s.created_at DESC LIMIT ?").all(userId,limit);
}
export async function approveMemorySuggestion(suggestionId:string,userId:string,action:"create"|"update"="create") {
  const suggestion=db.prepare("SELECT * FROM memory_suggestions WHERE id=? AND user_id=? AND status='pending'").get(suggestionId,userId) as {id:string;content:string;category:string;source_session_id?:string;session_id?:string;duplicate_memory_id?:string}|undefined;
  if(!suggestion)throw new Error("Pending memory suggestion not found");
  let saved;
  const targetId=action==="update"?suggestion.duplicate_memory_id:undefined;
  if(targetId&&db.prepare("SELECT id FROM memories WHERE id=? AND user_id=?").get(targetId,userId))saved=await update(targetId,userId,{content:suggestion.content,category:suggestion.category});
  else saved=await remember({userId,content:suggestion.content,category:suggestion.category,sourceSessionId:suggestion.session_id});
  db.prepare("UPDATE memory_suggestions SET status='approved',reviewed_at=? WHERE id=? AND user_id=?").run(now(),suggestionId,userId);
  return saved;
}
export function rejectMemorySuggestion(suggestionId:string,userId:string) {
  const result=db.prepare("UPDATE memory_suggestions SET status='rejected',reviewed_at=? WHERE id=? AND user_id=? AND status='pending'").run(now(),suggestionId,userId);
  return Number(result.changes)>0;
}

export function listMemoryVersions(memoryId:string,userId:string) {
  if(!db.prepare("SELECT id FROM memories WHERE id=? AND user_id=?").get(memoryId,userId))return null;
  return db.prepare("SELECT id,memory_id,content,category,importance,expires_at,changed_at,change_type FROM memory_versions WHERE memory_id=? AND user_id=? ORDER BY changed_at DESC").all(memoryId,userId);
}
export async function archiveMemory(memoryId:string,userId:string) {
  const ts=now();const result=db.prepare("UPDATE memories SET archived_at=?,updated_at=? WHERE id=? AND user_id=? AND archived_at IS NULL").run(ts,ts,memoryId,userId);
  if(Number(result.changes)>0){try{await withVectorWrite(async()=>{await getVectorStore().delete("memory",[memoryId]);});}catch{}}
  return Number(result.changes)>0;
}
export async function restoreMemory(memoryId:string,userId:string) {
  const result=db.prepare("UPDATE memories SET archived_at=NULL,expires_at=NULL,updated_at=? WHERE id=? AND user_id=? AND archived_at IS NOT NULL").run(now(),memoryId,userId);
  if(Number(result.changes)>0){const row=db.prepare("SELECT content,category FROM memories WHERE id=? AND user_id=?").get(memoryId,userId) as {content:string;category:string};try{await index("memory",memoryId,userId,row.content,{category:row.category});}catch{}}
  return Number(result.changes)>0;
}
export function expireMemories(userId:string) {
  const ts=now();const result=db.prepare("UPDATE memories SET archived_at=?,updated_at=? WHERE user_id=? AND archived_at IS NULL AND expires_at IS NOT NULL AND expires_at<=?").run(ts,ts,userId,ts);
  return Number(result.changes);
}

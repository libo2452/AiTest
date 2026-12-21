import { db, id, now } from "../storage/database.js";

function redact(value:unknown,key=""):unknown{
 if(/authorization|token|secret|password|api.?key|cookie|context.?token/i.test(key))return "[REDACTED]";
 if(Array.isArray(value))return value.map(item=>redact(item));
 if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([name,item])=>[name,redact(item,name)]));
 if(typeof value==="string"&&value.length>4000)return value.slice(0,4000)+"…";
 return value;
}
export function recordChannelDiagnostic(channel:string,event:string,level:"info"|"warning"|"error"="info",message?:string,details:Record<string,unknown>={}){
 try{
  db.prepare("INSERT INTO channel_diagnostics(id,channel,event,level,message,details_json,created_at) VALUES(?,?,?,?,?,?,?)")
   .run(id(),channel,event,level,(message??"").slice(0,2000),JSON.stringify(redact(details)).slice(0,10000),now());
 }catch(error){console.warn("[Channel diagnostics] persistence failed:",error);}
}

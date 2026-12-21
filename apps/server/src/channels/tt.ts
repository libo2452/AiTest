import { createHash, randomInt, randomUUID, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { db, now } from "../storage/database.js";
import { sessions } from "../storage/repositories.js";
import { chatRoutes } from "../routes/chat.js";
import { extractDocumentText } from "../files/document-parser.js";
import { recordChannelDiagnostic } from "./diagnostics.js";

type TTConfig = { mtpHost:string; robotAppId:string; robotId:string; robotAppSecret:string; allowedUsers:string[]; replyMode?:"auto"|"quote"; reactionExpr?:string; deviceName?:string; clientVersion?:string };
type MediaRef = { fileId:string; name:string };
export type TTInbound = { id:string; user:string; group:string; isGroup:boolean; type:string; text:string; images:MediaRef[]; files:MediaRef[]; unsupportedMedia:boolean; replyContent:unknown; mentions:unknown[]; messageId:string };
const settingKey="tt_channel_credentials";
let socket:WebSocket|undefined, running=false, reconnectTimer:ReturnType<typeof setTimeout>|undefined, heartbeat:ReturnType<typeof setInterval>|undefined;
let attempts=0,lastPacketAt=0, confirmed=false;
let connectionState:"stopped"|"connecting"|"socket_open"|"connected"|"reconnecting"|"error"="stopped";
let lastError:string|undefined,lastEvent:string|undefined,lastEventAt:string|undefined,connectedAt:string|undefined,reconnectDelayMs:number|undefined;
const pending=new Map<string,{resolve:(v:any)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
function key(){const secret=process.env.CHANNEL_CREDENTIALS_KEY;if(!secret||secret.length<24)throw Error("请配置至少 24 个字符的 CHANNEL_CREDENTIALS_KEY");return createHash("sha256").update(secret).digest();}
function saveConfig(c:TTConfig){const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key(),iv);const body=Buffer.concat([cipher.update(JSON.stringify(c),"utf8"),cipher.final()]);db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(settingKey,Buffer.concat([iv,cipher.getAuthTag(),body]).toString("base64"),now());}
function loadConfig():TTConfig|undefined{const row=db.prepare("SELECT value FROM app_settings WHERE key=?").get(settingKey) as {value:string}|undefined;if(!row)return;const b=Buffer.from(row.value,"base64");const d=createDecipheriv("aes-256-gcm",key(),b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]).toString("utf8")) as TTConfig;}
export function ttSignature(c:Pick<TTConfig,"robotId"|"robotAppSecret">,nonce:string,time:string){return createHash("sha256").update([c.robotId,c.robotAppSecret,nonce,time].sort().join("")).digest("hex");}
function nonce(){return String(randomInt(100000,1000000));}
function authFields(c:TTConfig){const n=nonce(),time=String(Date.now());return {no:c.robotAppId,pub:c.robotId,nonce:n,time,pubtoken:ttSignature(c,n,time)};}
function wsUrl(c:TTConfig){const n=nonce(),time=String(Date.now()),url=new URL("/oppo-robot/ws/robot","wss://"+c.mtpHost);url.searchParams.set("robotId",c.robotId);url.searchParams.set("nonce",n);url.searchParams.set("time",time);url.searchParams.set("token",ttSignature(c,n,time));url.searchParams.set("deviceName",c.deviceName??"Aether-Agent");url.searchParams.set("clientVersion",c.clientVersion??"1.0.0");return url.toString();}
function log(event:string,extra:Record<string,unknown>={}){lastEvent=event;lastEventAt=now();if(typeof extra.error==="string")lastError=extra.error;const level=/error|failed|timeout|close/i.test(event)?"error":/scheduled|reconnect/i.test(event)?"warning":"info";recordChannelDiagnostic("tt",event,level,typeof extra.error==="string"?extra.error:typeof extra.message==="string"?extra.message:undefined,extra);console.info("[TT]",JSON.stringify({event,at:lastEvent,...extra}));}
function flatNodes(value:any):any[]{if(!Array.isArray(value))return [];return value.flatMap(x=>Array.isArray(x)?flatNodes(x):[x]);}
export function parseInbound(packet:any):TTInbound|null{
 const root=packet?.data??packet,event=root?.event,header=root?.header,sender=event?.sender,message=event?.message;
 if(packet?.type!=="event"||!header||!sender?.userCode||!message?.messageId)return null;
 const type=String(message.messageType??""),isGroup=Number(message.groupType)===2,group=String(message.groupId??"");
 const images:MediaRef[]=[],files:MediaRef[]=[],mentions:unknown[]=[];let unsupportedMedia=false,text="";
 const add=(list:MediaRef[],node:any)=>{const fileId=String(node?.fileId??node?.imageId??node?.mediaId??"");if(!fileId||list.some(x=>x.fileId===fileId))return;list.push({fileId,name:String(node?.name??node?.fileName??(list===images?"image":"file"))});};
 if(type==="1"||type==="2")text=String(message.content?.text??"");
 else if(type==="23"){
  for(const node of flatNodes(message.content?.content)){
   const tag=String(node?.tag??"").toLowerCase(),v=node?.[tag]??node?.value??node;
   if(tag==="text")text+=String(v?.text??node?.text??"");
   else if(tag==="img"||tag==="image"){add(images,v);text+=`[图片${images.length}]`;}
   else if(tag==="file"||tag==="attachment"){add(files,v);text+=`[附件${files.length}：${files.at(-1)?.name}]`;}
   else if(tag==="link"){const label=String(v?.text??v?.title??"链接"),url=String(v?.url??"");text+=url?`${label} (${url})`:label;}
   else if(tag==="at")mentions.push(v);
   else if(tag==="video"||tag==="audio")unsupportedMedia=true;
  }
 } else if(type==="8"){
  const media=message.content??{},name=String(media.name??media.fileName??"media"),ext=name.split(".").pop()?.toLowerCase()??"";
  if(Number(media.ftype)===3)unsupportedMedia=true;
  else if(Number(media.ftype)===1||/^(png|jpe?g|gif|webp|bmp)$/.test(ext)){add(images,media);text="[图片1]";}
  else {add(files,media);text=`[附件1：${name}]`;}
 } else return null;
 return {id:`${String(message.messageId)}`,messageId:String(message.messageId),user:String(sender.userCode),group,isGroup,type,text:text.trim(),images,files,unsupportedMedia,replyContent:message.replyContent??null,mentions};
}
function request(data:any,messageId?:string):Promise<any>{
 if(!socket||socket.readyState!==WebSocket.OPEN||!confirmed)return Promise.reject(Object.assign(Error("TT 尚未连接"),{delivery:"not_sent"}));
 const requestId=randomUUID();
 return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(requestId);reject(Error("TT send request timed out; delivery is uncertain"));},15000);pending.set(requestId,{resolve,reject,timer});socket!.send(JSON.stringify({type:"sendMessage",requestId,data,...(messageId?{messageId}:{})}));});
}

function controlRequest(type:"getUploadToken"|"getDownloadToken"):Promise<any>{
 if(!socket||socket.readyState!==WebSocket.OPEN||!confirmed)return Promise.reject(Object.assign(Error("TT 尚未连接"),{delivery:"not_sent"}));
 const requestId=randomUUID();
 return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(requestId);reject(Object.assign(Error(type+" timed out"),{delivery:"not_sent"}));},15000);pending.set(requestId,{resolve,reject,timer});try{socket!.send(JSON.stringify({type,requestId}));}catch(error){clearTimeout(timer);pending.delete(requestId);reject(Object.assign(error instanceof Error?error:Error(String(error)),{delivery:"not_sent"}));}});
}
function extractToken(response:any):string{const value=response?.data?.token??response?.token??(typeof response?.data==="string"?response.data:undefined);if(typeof value!=="string"||!value)throw Object.assign(Error("TT token response did not contain a token"),{delivery:"not_sent"});return value;}
const IMAGE_LIMIT=20*1024*1024,FILE_LIMIT=50*1024*1024;
function imageMime(buffer:Buffer):string|undefined{
 if(buffer.length>=8&&buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return "image/png";
 if(buffer.length>=3&&buffer[0]===255&&buffer[1]===216&&buffer[2]===255)return "image/jpeg";
 if(buffer.length>=6&&["GIF87a","GIF89a"].includes(buffer.subarray(0,6).toString("ascii")))return "image/gif";
 if(buffer.length>=12&&buffer.toString("ascii",0,4)==="RIFF"&&buffer.toString("ascii",8,12)==="WEBP")return "image/webp";
 if(buffer.length>=2&&buffer[0]===0x42&&buffer[1]===0x4d)return "image/bmp";
 return undefined;
}
async function boundedBody(response:Response,limit:number):Promise<Buffer>{
 const declared=Number(response.headers.get("content-length")??0);if(declared>limit)throw Object.assign(Error("TT attachment exceeds size limit"),{delivery:"not_sent"});
 if(!response.body)throw Object.assign(Error("TT attachment response has no body"),{delivery:"not_sent"});
 const reader=response.body.getReader(),chunks:Buffer[]=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw Object.assign(Error("TT attachment exceeds size limit"),{delivery:"not_sent"});}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
 return Buffer.concat(chunks,total);
}
async function downloadAttachment(c:TTConfig,media:MediaRef,isImage:boolean):Promise<{buffer:Buffer;mime?:string}>{
 const token=extractToken(await controlRequest("getDownloadToken"));
 const form=new FormData();form.set("token",token);
 let response:Response;try{response=await fetch("https://"+c.mtpHost+"/docrest/open/downloadfile?fileId="+encodeURIComponent(media.fileId),{method:"POST",body:form,redirect:"error",signal:AbortSignal.timeout(30000)});}catch(error){throw Object.assign(Error("TT attachment download failed: "+String(error)),{delivery:"not_sent"});}
 if(!response.ok)throw Object.assign(Error("TT attachment download failed ("+response.status+")"),{delivery:"not_sent"});
 const buffer=await boundedBody(response,isImage?IMAGE_LIMIT:FILE_LIMIT);
 if(isImage){const mime=imageMime(buffer);if(!mime)throw Object.assign(Error("TT image magic-byte validation failed"),{delivery:"not_sent"});return {buffer,mime};}
 const ext=media.name.split(".").pop()?.toLowerCase()??"";
 const allowed=new Set(["pdf","doc","docx","xls","xlsx","ppt","pptx","txt","csv","md","json","log"]);
 if(!allowed.has(ext))throw Object.assign(Error("Unsupported TT attachment extension: "+ext),{delivery:"not_sent"});
 if(ext==="pdf"&&buffer.subarray(0,5).toString("ascii")!=="%PDF-")throw Object.assign(Error("Invalid PDF attachment signature"),{delivery:"not_sent"});
 if(["docx","xlsx","pptx"].includes(ext)&&!(buffer[0]===0x50&&buffer[1]===0x4b))throw Object.assign(Error("Invalid Office attachment signature"),{delivery:"not_sent"});
 if(["txt","csv","md","json","log"].includes(ext)){try{new TextDecoder("utf-8",{fatal:true}).decode(buffer);}catch{throw Object.assign(Error("Text attachment is not valid UTF-8"),{delivery:"not_sent"});}}
 const dir=resolve(process.env.TT_ATTACHMENT_DIR??"data/tt-attachments");await mkdir(dir,{recursive:true});await writeFile(resolve(dir,createHash("sha256").update(media.fileId).digest("hex")+"."+ext),buffer,{mode:0o600});
 return {buffer};
}
export async function sendTTFile(input:{userId:string;group?:boolean;fileName:string;buffer:Buffer;mimeType?:string}){
 const c=loadConfig();if(!c)throw Object.assign(Error("TT is not configured"),{delivery:"not_sent"});
 if(input.buffer.length>FILE_LIMIT)throw Object.assign(Error("TT outgoing attachment exceeds 50 MiB"),{delivery:"not_sent"});
 const token=extractToken(await controlRequest("getUploadToken"));
 const form=new FormData();form.set("token",token);const uploadBytes=new Uint8Array(input.buffer.length);uploadBytes.set(input.buffer);form.set("file",new Blob([uploadBytes.buffer],{type:input.mimeType??"application/octet-stream"}),input.fileName);
 let response:Response;try{response=await fetch("https://"+c.mtpHost+"/docrest/open/file/uploadfile",{method:"POST",body:form,redirect:"error",signal:AbortSignal.timeout(30000)});}catch(error){throw Object.assign(Error("TT attachment upload failed: "+String(error)),{delivery:"not_sent"});}
 if(!response.ok)throw Object.assign(Error("TT attachment upload failed ("+response.status+")"),{delivery:"not_sent"});
 const uploaded=await response.json() as any;const fileId=uploaded?.data?.[0]?.fileId;if(uploaded?.success!==true||typeof fileId!=="string"||!fileId)throw Object.assign(Error("TT upload response did not contain data[0].fileId"),{delivery:"not_sent"});
 const ext=input.fileName.split(".").pop()?.toLowerCase()??"bin";const media={imageId:fileId,name:input.fileName,size:input.buffer.length,imageType:ext,ftype:0,picWidth:0,picHeight:0};
 const ack=await request({type:8,msg:media,from:authFields(c),to:{receiveId:input.userId,receiveType:input.group?2:1}});
 if(ack?.success!==true)throw Object.assign(Error(ack?.error??ack?.message??"TT rejected attachment"),{delivery:"rejected"});
 return {fileId,delivery:"delivered"};
}

async function replyPart(c:TTConfig,msg:TTInbound,text:string){const from=authFields(c);const quote=msg.isGroup||c.replyMode==="quote";const data=quote?{type:2,msg:{text},from,groupId:msg.isGroup?msg.group:undefined,messageId:msg.messageId}:{type:2,msg:{text},from,to:{receiveId:msg.isGroup?msg.group:msg.user,receiveType:msg.isGroup?2:1}};const ack=await request(data,quote?msg.messageId:undefined);if(ack?.success!==true)throw Object.assign(Error(ack?.error??ack?.message??"TT rejected message"),{delivery:"rejected"});}
async function reply(c:TTConfig,msg:TTInbound,text:string){const clean=text.replace(/<codex-file-citation[^>]*>(.*?)<\/codex-file-citation>/g,"（来源：$1）");const parts=clean.match(/[\s\S]{1,3500}/g)??[""];for(const part of parts)await replyPart(c,msg,part);}
async function handleMessage(msg:TTInbound){const c=loadConfig();if(!c||!c.allowedUsers.includes(msg.user))return;const dedupe=`${c.robotId}:${msg.messageId}`;const seenKey="tt_seen";const raw=(db.prepare("SELECT value FROM app_settings WHERE key=?").get(seenKey) as {value:string}|undefined)?.value??"[]";let seen:string[]=[];try{seen=JSON.parse(raw);}catch{}if(seen.includes(dedupe))return;
 const inboxId=dedupe;db.prepare("INSERT OR IGNORE INTO channel_inbox(channel,message_id,received_at,payload,status,attempts) VALUES('tt',?,?,?,'pending',0)").run(inboxId,now(),JSON.stringify(msg));const inbox=db.prepare("SELECT status,attempts FROM channel_inbox WHERE channel='tt' AND message_id=?").get(inboxId) as {status:string;attempts:number};if(inbox.status==="processed"||inbox.attempts>=5)return;db.prepare("UPDATE channel_inbox SET status='processing',attempts=attempts+1,last_error=NULL WHERE channel='tt' AND message_id=?").run(inboxId);
 try{const conversationKey=JSON.stringify([c.robotId,msg.isGroup?msg.group:"dm",msg.user]);const messageText=msg.unsupportedMedia?msg.text+"\n[暂不支持处理视频/语音附件]":msg.text;if(!messageText.trim()&&!msg.images.length&&!msg.files.length){db.prepare("UPDATE channel_inbox SET status='processed',processed_at=? WHERE channel='tt' AND message_id=?").run(now(),inboxId);return;}
 let conv=db.prepare("SELECT session_id FROM channel_conversations WHERE channel='tt' AND external_user_id=?").get(conversationKey) as {session_id:string}|undefined;let session=conv?sessions.get(conv.session_id):undefined;
 if(!session){session=sessions.create({userId:"local",channel:"tt",title:(msg.isGroup?"TT群聊":"TT私聊")+" · "+msg.user});db.prepare("INSERT INTO channel_conversations(channel,external_user_id,session_id,context_token,updated_at) VALUES('tt',?,?,NULL,?) ON CONFLICT(channel,external_user_id) DO UPDATE SET session_id=excluded.session_id,updated_at=excluded.updated_at").run(conversationKey,String(session.id),now());}
 const imageDataUrls:string[]=[];const attachmentNotes:string[]=[];let contextualMessage=messageText;
 for(const media of msg.images){const downloaded=await downloadAttachment(c,media,true);imageDataUrls.push("data:"+downloaded.mime+";base64,"+downloaded.buffer.toString("base64"));}
 for(const media of msg.files){const downloaded=await downloadAttachment(c,media,false);try{const extracted=await extractDocumentText(media.name,downloaded.buffer,{maxBytes:FILE_LIMIT,maxChars:200000,timeoutMs:30000});attachmentNotes.push("\n\n[附件内容："+media.name+"]\n"+extracted.text);if(extracted.warnings.length)attachmentNotes.push("[解析提示："+extracted.warnings.join("；")+"]");}catch(error){attachmentNotes.push("\n[附件 "+media.name+" 提取失败："+(error instanceof Error?error.message:String(error))+"]");}}
 const response=await chatRoutes.request("/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:contextualMessage+attachmentNotes.join(""),imageDataUrls,sessionId:session.id})});const result=await response.json() as {content?:string;error?:string};if(!response.ok)throw Error(result.error??"Aether chat failed");if(result.content)await reply(c,msg,result.content);
 db.prepare("UPDATE channel_inbox SET status='processed',processed_at=?,last_error=NULL WHERE channel='tt' AND message_id=?").run(now(),inboxId);seen.push(dedupe);seen=seen.slice(-5000);db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(seenKey,JSON.stringify(seen),now());
 }catch(error){const reason=error instanceof Error?error.message:String(error);db.prepare("UPDATE channel_inbox SET status=CASE WHEN attempts>=5 THEN 'dead' ELSE 'failed' END,last_error=? WHERE channel='tt' AND message_id=?").run(reason.slice(0,2000),inboxId);throw error;}
}
async function retryTTInbox(){const rows=db.prepare("SELECT message_id,payload FROM channel_inbox WHERE channel='tt' AND status IN ('pending','failed','processing') AND attempts<5 ORDER BY received_at LIMIT 20").all() as {message_id:string;payload:string}[];for(const row of rows){try{await handleMessage(JSON.parse(row.payload) as TTInbound);}catch(error){log("inbox.retry.failed",{messageId:row.message_id,error:String(error)});}}}

function onPacket(raw:string){lastPacketAt=Date.now();let packet:any;try{packet=JSON.parse(raw);}catch{return;}if(packet?.type==="connected"){confirmed=true;attempts=0;connectionState="connected";lastError=undefined;connectedAt=now();reconnectDelayMs=undefined;log("confirmed",{message:"TT 服务端已确认连接"});void retryTTInbox();return;}if(packet?.requestId&&pending.has(String(packet.requestId))){const item=pending.get(String(packet.requestId))!;clearTimeout(item.timer);pending.delete(String(packet.requestId));packet.success===false?item.reject(Object.assign(Error(packet.error??packet.message??"TT request rejected"),{delivery:packet.type==="sendMessageResult"?"rejected":"not_sent"})):item.resolve(packet);return;}if(packet?.type==="event"){const msg=parseInbound(packet);if(msg)void handleMessage(msg).catch(e=>log("message.error",{error:String(e)}));}}
function scheduleReconnect(){if(!running||reconnectTimer)return;const delay=Math.min(60000,Math.round(5000*Math.pow(1.5,attempts++)));connectionState="reconnecting";reconnectDelayMs=delay;log("reconnect.scheduled",{delay,attempt:attempts});reconnectTimer=setTimeout(()=>{reconnectTimer=undefined;connect();},delay);}
function connect(){const c=loadConfig();if(!running||!c)return;confirmed=false;connectionState="connecting";lastError=undefined;reconnectDelayMs=undefined;lastPacketAt=Date.now();log("connect.start",{host:c.mtpHost,robotId:c.robotId});let ws:WebSocket;try{ws=new WebSocket(wsUrl(c));}catch(e){connectionState="error";lastError=String(e);log("connect.error",{error:lastError});scheduleReconnect();return;}socket=ws;const handshake=setTimeout(()=>{if(!confirmed){connectionState="error";lastError="WebSocket 已建立或尝试建立，但 15 秒内未收到服务端 connected 确认包";log("handshake.timeout",{error:lastError});try{ws.close();}catch{}}},15000);
 ws.addEventListener("open",()=>{connectionState="socket_open";log("socket.open",{message:"WebSocket 握手已完成，等待业务 connected 确认包"});});
 ws.addEventListener("message",event=>onPacket(String(event.data)));
 ws.addEventListener("error",event=>{connectionState="error";const detail=String((event as ErrorEvent).message||"WebSocket error（底层未提供详细原因，请结合服务端日志检查地址、网络及鉴权）");lastError=detail;log("socket.error",{error:detail});});
 ws.addEventListener("close",event=>{clearTimeout(handshake);confirmed=false;if(socket===ws)socket=undefined;const reason=event.reason?String(event.reason):"";if(running){connectionState="reconnecting";lastError=lastError??`WebSocket 已关闭（code=${event.code}${reason?`, reason=${reason}`:""}）`;}else connectionState="stopped";log("socket.close",{code:event.code,reason,wasClean:event.wasClean});for(const [id,item] of pending){clearTimeout(item.timer);item.reject(Error("TT connection closed; delivery is uncertain"));pending.delete(id);}if(running)scheduleReconnect();});
 if(heartbeat)clearInterval(heartbeat);heartbeat=setInterval(()=>{if(!socket||socket.readyState!==WebSocket.OPEN)return;if(Date.now()-lastPacketAt>95000){log("heartbeat.timeout");socket.close();return;}socket.send(JSON.stringify({type:"ping"}));},30000);
}
export function configureTT(input:TTConfig){if(!input.mtpHost||!input.robotAppId||!input.robotId||!input.robotAppSecret||!input.allowedUsers.length)throw Error("mtpHost、robotAppId、robotId、robotAppSecret、allowedUsers 均为必填");input.mtpHost=input.mtpHost.replace(/^https?:\/\//,"").replace(/\/$/,"");saveConfig(input);startTTMonitor();}
export function ttStatus(){const c=loadConfig();return {configured:Boolean(c),connected:Boolean(confirmed&&socket?.readyState===WebSocket.OPEN),connectionState,lastError,lastEvent,lastEventAt,connectedAt,reconnectDelayMs,reconnectAttempt:attempts,robotId:c?.robotId,allowedUsers:c?.allowedUsers??[],mtpHost:c?.mtpHost};}
export function startTTMonitor(){if(running)return;running=true;if(loadConfig())connect();}
export function stopTTMonitor(){running=false;confirmed=false;connectionState="stopped";reconnectDelayMs=undefined;if(reconnectTimer)clearTimeout(reconnectTimer);if(heartbeat)clearInterval(heartbeat);reconnectTimer=undefined;heartbeat=undefined;socket?.close();socket=undefined;}
export function disconnectTT(){stopTTMonitor();db.prepare("DELETE FROM app_settings WHERE key IN (?,?)").run(settingKey,"tt_seen");}

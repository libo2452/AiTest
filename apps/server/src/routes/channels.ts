import { Hono } from "hono";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { db, now } from "../storage/database.js";
import { GenericWebhookAdapter } from "../channels/webhook.js";
import { beginWeChatLogin, disconnectWeChat, pollWeChatLogin, startWeChatMonitor, wechatStatus } from "../channels/wechat-clawbot.js";
import { chatRoutes } from "./chat.js";
import { sessions } from "../storage/repositories.js";
import { configureTT, disconnectTT, startTTMonitor, ttStatus } from "../channels/tt.js";
import { configureFeishu, disconnectFeishu, feishuStatus, receiveFeishuEvent } from "../channels/feishu.js";

export const channelRoutes = new Hono();
const adapter = new GenericWebhookAdapter();
function channelCounts(channel:string){
 const messages=db.prepare("SELECT COUNT(*) AS count FROM messages m JOIN sessions s ON s.id=m.session_id WHERE s.channel=?").get(channel) as {count:number};
 const sessionsCount=db.prepare("SELECT COUNT(*) AS count FROM sessions WHERE channel=?").get(channel) as {count:number};
 const last=db.prepare("SELECT MAX(m.created_at) AS last_message_at FROM messages m JOIN sessions s ON s.id=m.session_id WHERE s.channel=?").get(channel) as {last_message_at?:string};
 const inbox=db.prepare("SELECT status,COUNT(*) AS count FROM channel_inbox WHERE channel=? GROUP BY status").all(channel) as Array<{status:string;count:number}>;
 return{messages:messages.count,sessions:sessionsCount.count,lastMessageAt:last.last_message_at??null,inbox:Object.fromEntries(inbox.map(x=>[x.status,x.count]))};
}
channelRoutes.get("/channels/overview",c=>{
 let wechat:any={},tt:any={},feishu:any={},webhook:any={};
 try{wechat=wechatStatus();}catch(error){wechat={connected:false,error:error instanceof Error?error.message:String(error)};}
 try{tt=ttStatus();}catch(error){tt={configured:false,connected:false,lastError:error instanceof Error?error.message:String(error)};}
 try{feishu=feishuStatus();}catch(error){feishu={configured:false,lastError:error instanceof Error?error.message:String(error)};}
 try{webhook={configured:Boolean(currentWebhookToken()),source:process.env.WEBHOOK_TOKEN?"environment":storedWebhookToken()?"database":"none"};}catch(error){webhook={configured:false,lastError:error instanceof Error?error.message:String(error)};}
 const channels=[
  {id:"web",name:"Web Chat",configured:true,connected:true,state:"online",...channelCounts("web")},
  {id:"webhook",name:"Generic Webhook",...webhook,connected:Boolean(webhook.configured),state:webhook.configured?"configured":"unconfigured",...channelCounts("webhook")},
  {id:"wechat-clawbot",name:"微信 ClawBot",...wechat,connected:Boolean(wechat.connected&&wechat.polling),state:wechat.polling?"online":wechat.connected?"bound":"offline",...channelCounts("wechat-clawbot")},
  {id:"feishu",name:"飞书 / Lark",...feishu,connected:Boolean(feishu.configured),state:feishu.configured?"configured":"unconfigured",...channelCounts("feishu")},
  {id:"tt",name:"TT 机器人",...tt,state:tt.connectionState??"stopped",...channelCounts("tt")}
 ];
 const recentMessages=db.prepare("SELECT m.id,m.role,m.content,m.created_at,s.channel,s.title AS session_title FROM messages m JOIN sessions s ON s.id=m.session_id WHERE s.channel<>'web' ORDER BY m.created_at DESC LIMIT 20").all() as Array<Record<string,unknown>>;
 const recentFailures=db.prepare("SELECT channel,message_id,status,last_error AS error,received_at AS created_at FROM channel_inbox WHERE status IN ('failed','dead') AND last_error IS NOT NULL ORDER BY received_at DESC LIMIT 20").all() as Array<Record<string,unknown>>;
 const diagnostics=db.prepare("SELECT id,channel,event,level,message,details_json,created_at FROM channel_diagnostics ORDER BY created_at DESC LIMIT 30").all() as Array<Record<string,unknown>>;
 return c.json({generatedAt:now(),channels,recentMessages,recentFailures,diagnostics:diagnostics.map(row=>({...row,details:JSON.parse(String(row.details_json??"{}"))}))});
});
channelRoutes.get("/channels/logs",c=>{
 const channel=c.req.query("channel")??"",level=c.req.query("level")??"",limit=Math.min(200,Math.max(1,Number(c.req.query("limit")??100)));
 const diagnostics=db.prepare("SELECT id,channel,event,level,message,details_json,created_at FROM channel_diagnostics WHERE (?='' OR channel=?) AND (?='' OR level=?) ORDER BY created_at DESC LIMIT ?").all(channel,channel,level,level,limit) as Array<Record<string,unknown>>;
 const inboxRaw=db.prepare("SELECT channel,message_id,status,last_error AS message,received_at AS created_at,attempts FROM channel_inbox WHERE (?='' OR channel=?) AND status IN ('failed','dead','processing') ORDER BY received_at DESC LIMIT ?").all(channel,channel,limit) as Array<Record<string,unknown>>;const inbox=inboxRaw.map(row=>({...row,id:String(row.channel)+":"+String(row.message_id),event:"inbox."+String(row.status),level:row.status==="failed"||row.status==="dead"?"error":"warning"}));
 const webhook=db.prepare("SELECT id,'webhook' AS channel,'request.'||status AS event,CASE WHEN status='success' THEN 'info' ELSE 'error' END AS level,error AS message,created_at FROM webhook_audit_logs WHERE (?='' OR 'webhook'=?) ORDER BY created_at DESC LIMIT ?").all(channel,channel,limit) as Array<Record<string,unknown>>;
 const records=[...diagnostics,...inbox,...webhook].filter(row=>!level||row.level===level).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,limit);
 return c.json({records});
});

const webhookSettingKey="webhook_channel_token";
function webhookEncryptionKey(){const secret=process.env.CHANNEL_CREDENTIALS_KEY;if(!secret||secret.length<24)throw new Error("请配置至少 24 个字符的 CHANNEL_CREDENTIALS_KEY");return createHash("sha256").update(secret).digest();}
function storedWebhookToken(){const row=db.prepare("SELECT value FROM app_settings WHERE key=?").get(webhookSettingKey) as {value:string}|undefined;if(!row)return undefined;const bytes=Buffer.from(row.value,"base64"),decipher=createDecipheriv("aes-256-gcm",webhookEncryptionKey(),bytes.subarray(0,12));decipher.setAuthTag(bytes.subarray(12,28));return Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString("utf8");}
function currentWebhookToken(){return process.env.WEBHOOK_TOKEN||storedWebhookToken();}
function saveWebhookToken(token:string){const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",webhookEncryptionKey(),iv),body=Buffer.concat([cipher.update(token,"utf8"),cipher.final()]);db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(webhookSettingKey,Buffer.concat([iv,cipher.getAuthTag(),body]).toString("base64"),now());}
function auditWebhook(status:string,userId?:string,chatId?:string,error?:string){db.prepare("INSERT INTO webhook_audit_logs(id,status,external_user_id,external_chat_id,error,created_at) VALUES(?,?,?,?,?,?)").run(crypto.randomUUID(),status,userId??null,chatId??null,error??null,now());}
channelRoutes.get("/channels/webhook/logs",c=>c.json({records:db.prepare("SELECT id,status,external_user_id,external_chat_id,error,created_at FROM webhook_audit_logs ORDER BY created_at DESC LIMIT 50").all()}));
channelRoutes.get("/channels/webhook/status",c=>{try{return c.json({configured:Boolean(currentWebhookToken()),managed:!process.env.WEBHOOK_TOKEN,source:process.env.WEBHOOK_TOKEN?"environment":storedWebhookToken()?"database":"none",endpoint:"/api/channels/webhook",authHeader:"X-Webhook-Token",testEndpoint:"/api/channels/webhook/test"});}catch(error){return c.json({error:error instanceof Error?error.message:"Webhook status failed"},500);}});
channelRoutes.put("/channels/webhook/config",async c=>{if(process.env.WEBHOOK_TOKEN)return c.json({error:"当前使用环境变量 WEBHOOK_TOKEN 管理凭据；请修改服务端环境变量后重启"},409);const body=await c.req.json().catch(()=>({})) as {token?:unknown};if(typeof body.token!=="string"||body.token.length<32||body.token.length>512)return c.json({error:"Token 长度必须为 32 到 512 个字符"},400);try{saveWebhookToken(body.token);return c.json({ok:true,configured:true,source:"database"});}catch(error){return c.json({error:error instanceof Error?error.message:"Webhook token save failed"},400);}});
channelRoutes.delete("/channels/webhook/config",c=>{db.prepare("DELETE FROM app_settings WHERE key=?").run(webhookSettingKey);return c.json({ok:true,configured:Boolean(process.env.WEBHOOK_TOKEN),source:process.env.WEBHOOK_TOKEN?"environment":"none"});});
channelRoutes.post("/channels/webhook/test",async c=>{
 const token=c.req.header("X-Webhook-Token");if(!currentWebhookToken()||token!==currentWebhookToken())return c.json({error:"Webhook Token 无效或未配置"},401);
 try{const message=await adapter.parse(c.req.raw);return c.json({ok:true,validated:true,channel:message.channel,externalUserId:message.externalUserId,externalChatId:message.externalChatId,textLength:message.text.length,message:"认证和消息格式校验成功；测试请求不会触发 Agent。"});}catch(error){return c.json({error:error instanceof Error?error.message:"Invalid webhook payload"},400);}
});
channelRoutes.post("/channels/webhook",async c=>{
 const token=c.req.header("X-Webhook-Token");if(!currentWebhookToken()||token!==currentWebhookToken()){auditWebhook("unauthorized");return c.json({error:"Unauthorized"},401);}
 let userId:string|undefined,chatId:string|undefined;
 try{const m=await adapter.parse(c.req.raw);userId=m.externalUserId;chatId=m.externalChatId;let session=sessions.list("local").find(x=>x.channel===m.channel&&x.title===m.externalChatId);session??=sessions.create({userId:"local",channel:m.channel,title:m.externalChatId});const response=await chatRoutes.request("/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:m.text,sessionId:session.id})});const body=await response.text();auditWebhook(response.ok?"success":"error",userId,chatId,response.ok?undefined:body.slice(0,1000));return new Response(body,{status:response.status,headers:{"Content-Type":"application/json"}});}catch(error){const message=error instanceof Error?error.message:"Invalid webhook";auditWebhook("error",userId,chatId,message);return c.json({error:message},400);}
});
channelRoutes.post("/channels/webhook/:token", async c => {
  const token=c.req.header("X-Webhook-Token")??c.req.param("token");if (!currentWebhookToken() || token !== currentWebhookToken()){auditWebhook("unauthorized");return c.json({ error: "Unauthorized" }, 401);}
  let userId:string|undefined,chatId:string|undefined;
  try {
    const m = await adapter.parse(c.req.raw);userId=m.externalUserId;chatId=m.externalChatId;
    let session = sessions.list("local").find(x => x.channel === m.channel && x.title === m.externalChatId);
    session ??= sessions.create({ userId: "local", channel: m.channel, title: m.externalChatId });
    const response = await chatRoutes.request("/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: m.text, sessionId: session.id }) });const body=await response.text();auditWebhook(response.ok?"success":"error",userId,chatId,response.ok?undefined:body.slice(0,1000));
    return new Response(body, { status: response.status, headers: { "Content-Type": "application/json" } });
  } catch (error) { const message=error instanceof Error?error.message:"Invalid webhook";auditWebhook("error",userId,chatId,message);return c.json({ error: message }, 400); }
});

channelRoutes.get("/channels/wechat-clawbot/status", c => {
  try { return c.json(wechatStatus()); }
  catch (error) { return c.json({ error: error instanceof Error ? error.message : "Unable to read channel status" }, 500); }
});
channelRoutes.post("/channels/wechat-clawbot/login", async c => {
  console.info("[WeChat ClawBot] login route requested");
  try { const login = await beginWeChatLogin(); return c.json({ loginId: login.loginId, qrCodeUrl: login.qrImage }, 201); }
  catch (error) {
    console.error("[WeChat ClawBot] QR creation failed:", error);
    return c.json({ error: error instanceof Error ? error.message : "Unable to start WeChat login" }, 502);
  }
});
channelRoutes.get("/channels/wechat-clawbot/login/:id", async c => {
  try { return c.json(await pollWeChatLogin(c.req.param("id"), c.req.query("verifyCode"))); }
  catch (error) {
    console.error("[WeChat ClawBot] QR status polling failed:", error);
    return c.json({ error: error instanceof Error ? error.message : "Unable to poll WeChat login" }, 502);
  }
});
channelRoutes.post("/channels/wechat-clawbot/disconnect", async c => {
  try { await disconnectWeChat(); return c.json({ ok: true, connected: false }); }
  catch (error) { return c.json({ error: error instanceof Error ? error.message : "Unable to disconnect WeChat" }, 500); }
});


channelRoutes.get("/channels/feishu/status",c=>{try{return c.json(feishuStatus());}catch(error){return c.json({error:error instanceof Error?error.message:"Unable to read Feishu status"},500);}});
channelRoutes.put("/channels/feishu/config",async c=>{try{const body=await c.req.json() as {appId?:string;appSecret?:string;verificationToken?:string;encryptKey?:string;allowedOpenIds?:string[];domain?:"feishu"|"lark"};if(!body.appId||!body.appSecret||!body.verificationToken)return c.json({error:"App ID、App Secret、Verification Token 均为必填"},400);configureFeishu({appId:body.appId,appSecret:body.appSecret,verificationToken:body.verificationToken,encryptKey:body.encryptKey||undefined,allowedOpenIds:Array.isArray(body.allowedOpenIds)?body.allowedOpenIds:[],domain:body.domain==="lark"?"lark":"feishu"});return c.json({ok:true,...feishuStatus()});}catch(error){return c.json({error:error instanceof Error?error.message:"Unable to save Feishu configuration"},400);}});
channelRoutes.post("/channels/feishu/disconnect",c=>{disconnectFeishu();return c.json({ok:true,...feishuStatus()});});
channelRoutes.post("/channels/feishu/events",async c=>{const raw=Buffer.from(await c.req.arrayBuffer());const result=await receiveFeishuEvent(raw,c.req.raw.headers);return c.json(result.body,result.status as 200|400|401|503);});

channelRoutes.get("/channels/tt/status",c=>{try{return c.json(ttStatus());}catch(error){return c.json({error:error instanceof Error?error.message:"Unable to read TT status"},500);}});
channelRoutes.put("/channels/tt/config",async c=>{try{const body=await c.req.json() as {mtpHost?:string;robotAppId?:string;robotId?:string;robotAppSecret?:string;allowedUsers?:string[];replyMode?:"auto"|"quote";reactionExpr?:string;deviceName?:string;clientVersion?:string};if(!body.mtpHost||!body.robotAppId||!body.robotId||!body.robotAppSecret||!Array.isArray(body.allowedUsers))return c.json({error:"mtpHost、robotAppId、robotId、robotAppSecret、allowedUsers 均为必填"},400);configureTT({mtpHost:body.mtpHost,robotAppId:body.robotAppId,robotId:body.robotId,robotAppSecret:body.robotAppSecret,allowedUsers:body.allowedUsers.map(x=>String(x).trim()).filter(Boolean),replyMode:body.replyMode??"auto",reactionExpr:body.reactionExpr,deviceName:body.deviceName,clientVersion:body.clientVersion});return c.json({ok:true,...ttStatus()});}catch(error){return c.json({error:error instanceof Error?error.message:"Unable to save TT configuration"},400);}});
channelRoutes.post("/channels/tt/disconnect",c=>{disconnectTT();return c.json({ok:true,...ttStatus()});});

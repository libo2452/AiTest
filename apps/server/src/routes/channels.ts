import { Hono } from "hono";
import { GenericWebhookAdapter } from "../channels/webhook.js";
import { beginWeChatLogin, disconnectWeChat, pollWeChatLogin, startWeChatMonitor, wechatStatus } from "../channels/wechat-clawbot.js";
import { chatRoutes } from "./chat.js";
import { sessions } from "../storage/repositories.js";
import { configureTT, disconnectTT, startTTMonitor, ttStatus } from "../channels/tt.js";
import { configureFeishu, disconnectFeishu, feishuStatus, receiveFeishuEvent } from "../channels/feishu.js";

export const channelRoutes = new Hono();
const adapter = new GenericWebhookAdapter();
channelRoutes.get("/channels/webhook/status",c=>c.json({configured:Boolean(process.env.WEBHOOK_TOKEN),endpoint:"/api/channels/webhook",authHeader:"X-Webhook-Token",testEndpoint:"/api/channels/webhook/test"}));
channelRoutes.post("/channels/webhook/test",async c=>{
 const token=c.req.header("X-Webhook-Token");if(!process.env.WEBHOOK_TOKEN||token!==process.env.WEBHOOK_TOKEN)return c.json({error:"Webhook Token 无效或未配置"},401);
 try{const message=await adapter.parse(c.req.raw);return c.json({ok:true,validated:true,channel:message.channel,externalUserId:message.externalUserId,externalChatId:message.externalChatId,textLength:message.text.length,message:"认证和消息格式校验成功；测试请求不会触发 Agent。"});}catch(error){return c.json({error:error instanceof Error?error.message:"Invalid webhook payload"},400);}
});
channelRoutes.post("/channels/webhook",async c=>{
 const token=c.req.header("X-Webhook-Token");if(!process.env.WEBHOOK_TOKEN||token!==process.env.WEBHOOK_TOKEN)return c.json({error:"Unauthorized"},401);
 try{const m=await adapter.parse(c.req.raw);let session=sessions.list("local").find(x=>x.channel===m.channel&&x.title===m.externalChatId);session??=sessions.create({userId:"local",channel:m.channel,title:m.externalChatId});const response=await chatRoutes.request("/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:m.text,sessionId:session.id})});return new Response(await response.text(),{status:response.status,headers:{"Content-Type":"application/json"}});}catch(error){return c.json({error:error instanceof Error?error.message:"Invalid webhook"},400);}
});
channelRoutes.post("/channels/webhook/:token", async c => {
  const token=c.req.header("X-Webhook-Token")??c.req.param("token");if (!process.env.WEBHOOK_TOKEN || token !== process.env.WEBHOOK_TOKEN) return c.json({ error: "Unauthorized" }, 401);
  try {
    const m = await adapter.parse(c.req.raw);
    let session = sessions.list("local").find(x => x.channel === m.channel && x.title === m.externalChatId);
    session ??= sessions.create({ userId: "local", channel: m.channel, title: m.externalChatId });
    const response = await chatRoutes.request("/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: m.text, sessionId: session.id }) });
    return new Response(await response.text(), { status: response.status, headers: { "Content-Type": "application/json" } });
  } catch (error) { return c.json({ error: error instanceof Error ? error.message : "Invalid webhook" }, 400); }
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

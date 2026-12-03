import { Hono } from "hono";
import { GenericWebhookAdapter } from "../channels/webhook.js";
import { chatRoutes } from "./chat.js";
import { sessions } from "../storage/repositories.js";
export const channelRoutes=new Hono();
const webhook=new GenericWebhookAdapter();
channelRoutes.post("/channels/webhook/:token",async c=>{
 if(!process.env.WEBHOOK_TOKEN||c.req.param("token")!==process.env.WEBHOOK_TOKEN)return c.json({error:"Unauthorized"},401);
 try{
  const message=await webhook.parse(c.req.raw);
  let session=sessions.list().find(s=>s.channel===message.channel&&s.title===message.externalChatId);
  session??=sessions.create({channel:message.channel,title:message.externalChatId});
  const response=await chatRoutes.request("/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:message.text,sessionId:session.id})});
  return c.json(await response.json(),response.status);
 }catch(error){return c.json({error:error instanceof Error?error.message:"Invalid webhook"},400);}
});

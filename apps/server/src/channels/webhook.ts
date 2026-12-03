import type { ChannelAdapter, InboundMessage } from "./channel.js";
export class GenericWebhookAdapter implements ChannelAdapter {
 readonly name="webhook";
 async parse(request:Request):Promise<InboundMessage>{
  const body=await request.json() as Record<string,unknown>;
  if(typeof body.text!=="string"||!body.text.trim())throw new Error("Webhook payload requires text");
  return {channel:this.name,externalUserId:String(body.userId??"anonymous"),externalChatId:String(body.chatId??body.userId??"default"),text:body.text};
 }
}

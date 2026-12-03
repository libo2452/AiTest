export interface InboundMessage { channel:string; externalUserId:string; externalChatId:string; text:string }
export interface ChannelAdapter { readonly name:string; parse(request:Request):Promise<InboundMessage> }

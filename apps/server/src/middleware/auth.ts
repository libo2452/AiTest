import {createHmac,timingSafeEqual} from "node:crypto";
import {getCookie} from "hono/cookie";
import type {Context,Next} from "hono";
export function currentUserId(c:Context):string{
 const token=getCookie(c,"aether_session"),secret=process.env.SESSION_SECRET??"";
 if(token&&secret){const[userId,signature]=token.split(".");if(userId&&signature){const expected=createHmac("sha256",secret).update(userId).digest("hex");if(signature.length===expected.length&&timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return userId;}}
 return "local";
}
export async function requireConfiguredAuth(c:Context,next:Next){
 if(c.req.path.startsWith("/api/auth/")||c.req.path==="/api/channels/feishu/events")return next();
 if(process.env.NODE_ENV==="production"&&process.env.REQUIRE_AUTH==="true"&&currentUserId(c)==="local")return c.json({error:"Authentication required"},401);
 await next();
}

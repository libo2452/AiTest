import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { db, id, now } from "../storage/database.js";
const secret=process.env.SESSION_SECRET??"";
const sign=(value:string)=>createHmac("sha256",secret).update(value).digest("hex");
const cookieOptions={httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"Lax" as const,path:"/",maxAge:60*60*24*14};
export const authRoutes=new Hono();
authRoutes.get("/auth/me",c=>{
 const token=getCookie(c,"aether_session"); if(!token||!secret)return c.json({user:null});
 const [userId,signature]=token.split(".");
 if(!userId||!signature)return c.json({user:null});
 const expected=sign(userId);
 if(signature.length!==expected.length||!timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return c.json({user:null});
 const user=db.prepare("SELECT id,email,name,avatar_url,provider FROM users WHERE id=?").get(userId);
 return c.json({user:user??null});
});
authRoutes.get("/auth/github",c=>{
 if(!process.env.GITHUB_CLIENT_ID||!secret)return c.json({error:"GitHub OAuth is not configured"},503);
 const state=randomBytes(24).toString("hex");
 db.prepare("INSERT INTO oauth_states(state,created_at) VALUES(?,?)").run(state,now());
 const url=new URL("https://github.com/login/oauth/authorize");
 url.searchParams.set("client_id",process.env.GITHUB_CLIENT_ID);url.searchParams.set("redirect_uri",process.env.GITHUB_CALLBACK_URL??"http://localhost:8787/api/auth/github/callback");
 url.searchParams.set("scope","read:user user:email");url.searchParams.set("state",state);
 return c.redirect(url.toString());
});
authRoutes.get("/auth/github/callback",async c=>{
 const state=c.req.query("state")??"",code=c.req.query("code")??"";
 const valid=db.prepare("SELECT state FROM oauth_states WHERE state=?").get(state);
 db.prepare("DELETE FROM oauth_states WHERE state=?").run(state);
 if(!valid||!code)return c.text("Invalid OAuth state",400);
 const tokenResponse=await fetch("https://github.com/login/oauth/access_token",{method:"POST",headers:{Accept:"application/json","Content-Type":"application/json"},body:JSON.stringify({client_id:process.env.GITHUB_CLIENT_ID,client_secret:process.env.GITHUB_CLIENT_SECRET,code})});
 if(!tokenResponse.ok)return c.text("OAuth token exchange failed",502);
 const token=await tokenResponse.json() as {access_token?:string};
 if(!token.access_token)return c.text("OAuth token missing",502);
 const profileResponse=await fetch("https://api.github.com/user",{headers:{Authorization:`Bearer ${token.access_token}`,Accept:"application/vnd.github+json"}});
 if(!profileResponse.ok)return c.text("GitHub profile request failed",502);
 const profile=await profileResponse.json() as {id:number;login:string;name:string|null;avatar_url:string};
 const userId=String(profile.id);
 db.prepare("INSERT INTO users(id,name,avatar_url,provider,provider_id,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,avatar_url=excluded.avatar_url")
 .run(userId,profile.name??profile.login,profile.avatar_url,"github",userId,now());
 setCookie(c,"aether_session",`${userId}.${sign(userId)}`,cookieOptions);
 return c.redirect(process.env.WEB_URL??"http://localhost:5173");
});
authRoutes.post("/auth/logout",c=>{deleteCookie(c,"aether_session",{path:"/"});return c.json({ok:true});});

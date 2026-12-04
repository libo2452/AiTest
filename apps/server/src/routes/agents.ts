import { Hono } from "hono";
import { agentProfileRegistry } from "../agents/profile-registry.js";
import { modelRegistry } from "../config/models.js";
import { fileURLToPath } from "node:url";
const configFile=fileURLToPath(new URL("../../../../config/agents/profiles.yaml",import.meta.url));
let loaded:Promise<void>|undefined;
async function ensure(){loaded??=agentProfileRegistry.load(configFile);await loaded;}
export const agentRoutes=new Hono();
agentRoutes.get("/agents",async c=>{try{await ensure();return c.json({agents:agentProfileRegistry.list()});}catch(e){return c.json({error:e instanceof Error?e.message:"Agent listing failed"},500);}});
agentRoutes.post("/agents",async c=>{try{await ensure();const input=await c.req.json();if(input.modelId&&!modelRegistry.list().some(x=>x.id===input.modelId))return c.json({error:"所选模型不存在"},400);const profile=agentProfileRegistry.save(input);return c.json({agent:profile},201);}catch(e){return c.json({error:e instanceof Error?e.message:"Agent create failed"},400);}});
agentRoutes.put("/agents/:id",async c=>{try{await ensure();const body=await c.req.json() as Record<string,unknown>;if(body.id!==c.req.param("id"))return c.json({error:"Agent id cannot be changed"},400);if(body.modelId&&!modelRegistry.list().some(x=>x.id===body.modelId))return c.json({error:"所选模型不存在"},400);return c.json({agent:agentProfileRegistry.save(body)});}catch(e){return c.json({error:e instanceof Error?e.message:"Agent update failed"},400);}});
agentRoutes.delete("/agents/:id",async c=>{try{await ensure();agentProfileRegistry.remove(c.req.param("id"));return c.json({ok:true});}catch(e){return c.json({error:e instanceof Error?e.message:"Agent delete failed"},404);}});

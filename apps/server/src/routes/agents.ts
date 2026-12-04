import { Hono } from "hono";
import { agentProfileRegistry } from "../agents/profile-registry.js";
import { fileURLToPath } from "node:url";
const configFile=fileURLToPath(new URL("../../../../config/agents/profiles.yaml",import.meta.url));
let loaded:Promise<void>|undefined;
async function ensure(){loaded??=agentProfileRegistry.load(configFile);await loaded;}
function publicAgent<T extends {model?:{apiKeyEnv:string;baseUrl:string;model:string}}>(agent:T) {
  return { ...agent, model: agent.model ? { ...agent.model, apiKeyConfigured: Boolean(process.env[agent.model.apiKeyEnv]?.trim()) } : undefined };
}
export const agentRoutes=new Hono();
agentRoutes.get("/agents",async c=>{try{await ensure();return c.json({agents:agentProfileRegistry.list().map(publicAgent)});}catch(e){return c.json({error:e instanceof Error?e.message:"Agent listing failed"},500);}});
agentRoutes.post("/agents",async c=>{try{await ensure();const profile=agentProfileRegistry.save(await c.req.json());return c.json({agent:publicAgent(profile)},201);}catch(e){return c.json({error:e instanceof Error?e.message:"Agent create failed"},400);}});
agentRoutes.put("/agents/:id",async c=>{try{await ensure();const body=await c.req.json() as Record<string,unknown>;if(body.id!==c.req.param("id"))return c.json({error:"Agent id cannot be changed"},400);return c.json({agent:publicAgent(agentProfileRegistry.save(body as never))});}catch(e){return c.json({error:e instanceof Error?e.message:"Agent update failed"},400);}});
agentRoutes.delete("/agents/:id",async c=>{try{await ensure();agentProfileRegistry.remove(c.req.param("id"));return c.json({ok:true});}catch(e){return c.json({error:e instanceof Error?e.message:"Agent delete failed"},404);}});

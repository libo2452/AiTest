import {Hono} from "hono";
import {db} from "../storage/database.js";
import {loadMcpServerConfigs} from "../mcp/config.js";
import {McpConnectionManager} from "../mcp/connection-manager.js";
let managerPromise:Promise<McpConnectionManager>|undefined;
export function getMcpManager(){managerPromise??=loadMcpServerConfigs().then(configs=>new McpConnectionManager(configs,db));return managerPromise;}
export const mcpRoutes=new Hono();
mcpRoutes.get("/mcp/servers",async c=>{try{const m=await getMcpManager();return c.json({servers:m.listConfigs(),status:m.listStatus()});}catch(e){return c.json({error:e instanceof Error?e.message:"MCP config load failed"},500);}});
mcpRoutes.post("/mcp/servers/:id/connect",async c=>{try{return c.json({status:await(await getMcpManager()).connect(c.req.param("id"))});}catch(e){return c.json({error:e instanceof Error?e.message:"MCP connect failed"},502);}});
mcpRoutes.post("/mcp/servers/:id/reconnect",async c=>{try{return c.json({status:await(await getMcpManager()).reconnect(c.req.param("id"))});}catch(e){return c.json({error:e instanceof Error?e.message:"MCP reconnect failed"},502);}});
mcpRoutes.delete("/mcp/servers/:id",async c=>{await(await getMcpManager()).disconnect(c.req.param("id"));return c.json({ok:true});});
mcpRoutes.get("/mcp/servers/:id/tools",async c=>{try{return c.json({tools:(await getMcpManager()).listTools(c.req.param("id"))});}catch(e){return c.json({error:e instanceof Error?e.message:"Tools unavailable"},409);}});
mcpRoutes.post("/mcp/capabilities/:capability/call",async c=>{
 const body=await c.req.json().catch(()=>({})) as {arguments?:unknown;environment?:string;mode?:string};
 const environment=body.environment==="production"||body.environment==="staging"||body.environment==="test"?body.environment:"unknown";
 const mode=body.mode==="read_only"||body.mode==="human_confirmation"?body.mode:"automatic";
 try{return c.json({result:await(await getMcpManager()).callCapability(c.req.param("capability"),body.arguments??{},{environment,mode})});}
 catch(e){return c.json({error:e instanceof Error?e.message:"MCP call failed"},403);}
});
mcpRoutes.get("/mcp/audit",async c=>c.json({records:(await getMcpManager()).audit(Number(c.req.query("limit")??100))}));

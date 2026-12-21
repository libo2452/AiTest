import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { DatabaseSync } from "node:sqlite";
import type { McpServerConfig,McpServerStatus,DiscoveredMcpTool,McpCallContext } from "./types.js";
type Entry={config:McpServerConfig;client:Client;status:McpServerStatus;tools:DiscoveredMcpTool[]};
export class McpConnectionManager {
 private entries=new Map<string,Entry>();
 constructor(private configs:McpServerConfig[],private db:DatabaseSync){}
 async replaceConfigs(configs:McpServerConfig[]){for(const id of [...this.entries.keys()])await this.disconnect(id);this.configs=configs;}
 listConfigs(){return this.configs.map(config=>{let safeUrl=config.url;if(safeUrl){try{const parsed=new URL(safeUrl);parsed.username="";parsed.password="";parsed.search="";parsed.hash="";safeUrl=parsed.toString();}catch{safeUrl="[invalid-url]";}}return{id:config.id,name:config.name,enabled:config.enabled,transport:config.transport,...(safeUrl?{url:safeUrl}:{}),...(config.command?{command:config.command}:{}),capabilities:config.capabilities??{},productionReadOnlyTools:config.productionReadOnlyTools??[],...(config.auth?.bearerTokenEnvVar?{auth:{bearerTokenEnvVar:config.auth.bearerTokenEnvVar}}:{}),...(config.envVars?{envVars:config.envVars}:{})};});}
 listStatus():McpServerStatus[]{return this.configs.map(config=>this.entries.get(config.id)?.status??{id:config.id,name:config.name,enabled:config.enabled,transport:config.transport,status:"disconnected",tools:0});}
 async connect(id:string):Promise<McpServerStatus>{
  const config=this.configs.find(x=>x.id===id);if(!config)throw new Error("Unknown MCP server: "+id);
  const current=this.entries.get(id);if(current?.status.status==="connected")return current.status;
  let client:Client|undefined;
  const connecting:McpServerStatus={id,name:config.name,enabled:config.enabled,transport:config.transport,status:"connecting",tools:0};
  try{
   client=new Client({name:"aether-agent",version:"0.11.0"});
   let transport:Transport;
   if(config.transport==="streamable-http"){
    if(!config.url)throw new Error("MCP URL is required");
    const headers={...(config.headers??{})};if(config.auth?.bearerTokenEnvVar){const token=process.env[config.auth.bearerTokenEnvVar];if(!token)throw new Error("Missing MCP bearer token environment variable: "+config.auth.bearerTokenEnvVar);headers.Authorization="Bearer "+token;}transport=new StreamableHTTPClientTransport(new URL(config.url),{requestInit:{headers}});
   }else{
    if(!config.command)throw new Error("MCP stdio command is required");
    transport=new StdioClientTransport({command:config.command,args:config.args??[],cwd:config.cwd,env:{...process.env,...config.env} as Record<string,string>});
   }
   await client.connect(transport);
   const discovered=await client.listTools(),aliases=config.capabilities??{};
   const tools=discovered.tools.map(tool=>({name:tool.name,...(tool.description?{description:tool.description}:{}),inputSchema:tool.inputSchema as Record<string,unknown>,capability:Object.entries(aliases).find(([,name])=>name===tool.name)?.[0]??`mcp.${id}.${tool.name}`}));
   const status:McpServerStatus={...connecting,status:"connected",tools:tools.length,lastConnectedAt:new Date().toISOString()};
   this.entries.set(id,{config,client,status,tools});return status;
  }catch(error){
   await client?.close().catch(()=>undefined);
   const status:McpServerStatus={...connecting,status:"error",error:error instanceof Error?error.message:"MCP connection failed"};
   this.entries.set(id,{config,client:undefined as unknown as Client,status,tools:[]});throw error;
  }
 }
 async connectEnabled(){const configs=this.configs.filter(x=>x.enabled);return Promise.all(configs.map(async config=>{try{return{id:config.id,ok:true,status:await this.connect(config.id)};}catch(error){return{id:config.id,ok:false,error:error instanceof Error?error.message:"Connection failed"};}}));}
 async disconnect(id:string){const entry=this.entries.get(id);await entry?.client?.close().catch(()=>undefined);this.entries.delete(id);}
 async reconnect(id:string){await this.disconnect(id);return this.connect(id);}
 listTools(id:string){const entry=this.entries.get(id);if(!entry||entry.status.status!=="connected")throw new Error("MCP server is not connected: "+id);return entry.tools;}
 async callTool(serverId:string,toolName:string,args:unknown,context:McpCallContext,capability?:string){
  const entry=this.entries.get(serverId);if(!entry||entry.status.status!=="connected")throw new Error("MCP server is not connected: "+serverId);
  const descriptor=entry.tools.find(tool=>tool.name===toolName);if(!descriptor)throw new Error("Unknown MCP tool: "+toolName);
  const requiredCapability=capability??descriptor.capability;
  if(requiredCapability.startsWith("log.")&&!context.authorizedCapabilities?.includes(requiredCapability))throw new Error("Log access denied: load the logging/log-analysis Skill before querying logs");
  if(context.environment==="production"&&!(entry.config.productionReadOnlyTools??[]).includes(toolName))throw new Error("Production policy denied MCP tool: "+toolName);
  const started=Date.now();let status="success",failure:string|null=null,resultJson:string|null=null;
  const redact=(value:unknown,key=""):unknown=>{if(/authorization|token|secret|password|api.?key|cookie/i.test(key))return"[REDACTED]";if(Array.isArray(value))return value.map(x=>redact(x));if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,redact(v,k)]));return value;};
  try{const result=await entry.client.callTool({name:toolName,arguments:args&&typeof args==="object"?args as Record<string,unknown>:{}});if(result.isError){const parts=result.content as Array<{type?:string;text?:string}>;throw new Error(parts.map(item=>item.type==="text"?item.text??"":"").join("\n")||"MCP tool returned an error");}resultJson=JSON.stringify(redact(result)).slice(0,50000);return result;}
  catch(error){status="error";failure=error instanceof Error?error.message:"MCP tool call failed";throw error;}
  finally{this.db.prepare("INSERT INTO mcp_audit_logs(id,server_id,tool_name,capability,environment,arguments_json,result_json,status,duration_ms,error,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(crypto.randomUUID(),serverId,toolName,capability??null,context.environment??"unknown",JSON.stringify(redact(args)),resultJson,status,Date.now()-started,failure,new Date().toISOString());}
 }
 async callCapability(capability:string,args:unknown,context:McpCallContext){for(const entry of this.entries.values()){const tool=entry.tools.find(x=>x.capability===capability);if(tool)return this.callTool(entry.config.id,tool.name,args,context,capability);}throw new Error("No connected MCP tool provides capability: "+capability);}
 recordExternalAudit(serverId:string,toolName:string,args:unknown,environment:string,status="success",error:string|null=null){const redact=(value:unknown,key=""):unknown=>{if(/authorization|token|secret|password|api.?key|cookie/i.test(key))return"[REDACTED]";if(Array.isArray(value))return value.map(x=>redact(x));if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,redact(v,k)]));return value;};this.db.prepare("INSERT INTO mcp_audit_logs(id,server_id,tool_name,capability,environment,arguments_json,status,duration_ms,error,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(crypto.randomUUID(),serverId,toolName,"codex.direct",environment,JSON.stringify(redact(args)),status,0,error,new Date().toISOString());}
 audit(limit=100){return this.db.prepare("SELECT id,server_id,tool_name,capability,environment,arguments_json,result_json,status,duration_ms,error,created_at FROM mcp_audit_logs ORDER BY created_at DESC LIMIT ?").all(Math.max(1,Math.min(500,Math.floor(limit))));}
}

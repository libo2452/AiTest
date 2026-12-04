import type{McpConnectionManager}from"../mcp/connection-manager.js";import type{PluginRegistry}from"./registry.js";import type{PluginDefinition,PluginContext}from"./types.js";
function extractValue(key:string,message:string):unknown{
 const normalized=key.toLowerCase();
 if(["query","q","search","searchtext","keyword","text","message"].includes(normalized))return message;
 if(["traceid","trace_id"].includes(normalized)){const explicit=message.match(/(?:trace(?:id|_id)\\s*[:=]\\s*)([a-f0-9-]{8,})/i);const candidate=explicit?.[1]??message.match(/\\b[a-f0-9]{16,32}\\b/i)?.[0];if(candidate)return candidate;}
 if(["service","servicename","service_name"].includes(normalized)){const match=message.match(/service\\s*[:=]\\s*([\\w.-]+)/i);if(match)return match[1];}
 if(["level","loglevel","log_level"].includes(normalized)){const match=message.match(/\\b(ERROR|WARN|INFO|DEBUG|TRACE)\\b/i);if(match)return match[1].toUpperCase();}
 if(["limit","size","pagesize","page_size"].includes(normalized))return 50;
 return undefined;
}
export function registerMcpPlugins(registry:PluginRegistry,manager:McpConnectionManager):number{
 let count=0;
 for(const status of manager.listStatus()){
  if(status.status!=="connected")continue;
  for(const tool of manager.listTools(status.id)){
   const plugin:PluginDefinition<{message:string},unknown>={id:"mcp-"+status.id+"-"+tool.name,name:status.name+" / "+tool.name,version:"1.0.0",description:tool.description??"MCP tool "+tool.name,type:"mcp",capabilities:[tool.capability],route:{serverId:status.id},async execute(input,context:PluginContext){
    if(tool.capability.startsWith("log.")&&!context.authorizedCapabilities?.includes(tool.capability))throw new Error("Log access denied: load the logging/log-analysis Skill before querying logs");
    const schema=tool.inputSchema??{},properties=(schema.properties&&typeof schema.properties==="object"?schema.properties:{}) as Record<string,unknown>,required=Array.isArray(schema.required)?schema.required as string[]:[],args:Record<string,unknown>={};
    for(const key of Object.keys(properties)){const value=extractValue(key,input.message);if(value!==undefined)args[key]=value;}
    const missing=required.filter(key=>args[key]===undefined);if(missing.length)throw new Error("MCP tool "+tool.name+" requires additional information: "+missing.join(", "));
    return manager.callTool(status.id,tool.name,args,context,tool.capability);
   }};
   registry.register(plugin);count++;
  }
 }
 return count;
}

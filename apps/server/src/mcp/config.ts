import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parse } from "yaml";
import type { McpServerConfig } from "./types.js";
function interpolate(value:unknown):unknown {
 if(typeof value==="string") return value.replace(/\$\{([A-Z_][A-Z0-9_]*)\}/g,(_m,name:string)=>{const found=process.env[name];if(found===undefined)throw new Error(`MCP config references missing environment variable: ${name}`);return found;});
 if(Array.isArray(value)) return value.map(interpolate);
 if(value&&typeof value==="object") return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,interpolate(v)]));
 return value;
}
export async function loadMcpServerConfigs(path=process.env.MCP_CONFIG_PATH??resolve(process.cwd(),"config/mcp/servers.yaml")):Promise<McpServerConfig[]> {
 let source:string;
 try{source=await readFile(path,"utf8");}catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return[];throw error;}
 const parsed=parse(source) as {mcpServers?:Record<string,Record<string,unknown>>}|undefined;
 return Object.entries(parsed?.mcpServers??{}).map(([id,raw])=>{
  const item=interpolate(raw) as Record<string,unknown>,transport=item.transport;
  if(transport!=="streamable-http"&&transport!=="stdio")throw new Error(`Invalid MCP transport for ${id}`);
  if(transport==="streamable-http"&&typeof item.url!=="string")throw new Error(`MCP server ${id} requires url`);
  if(transport==="stdio"&&typeof item.command!=="string")throw new Error(`MCP server ${id} requires command`);
  return {id,name:typeof item.name==="string"?item.name:id,enabled:item.enabled!==false,transport,
   ...(typeof item.url==="string"?{url:item.url}:{}),...(typeof item.command==="string"?{command:item.command}:{}),
   ...(Array.isArray(item.args)?{args:item.args.map(String)}:{}),...(typeof item.cwd==="string"?{cwd:item.cwd}:{}),
   ...(item.headers&&typeof item.headers==="object"?{headers:item.headers as Record<string,string>}:{}),
   ...(item.env&&typeof item.env==="object"?{env:item.env as Record<string,string>}:{}),
   ...(item.capabilities&&typeof item.capabilities==="object"?{capabilities:item.capabilities as Record<string,string>}:{}),
   ...(Array.isArray(item.productionReadOnlyTools)?{productionReadOnlyTools:item.productionReadOnlyTools.map(String)}:{})};
 });
}

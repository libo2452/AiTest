import{spawn}from"node:child_process";import{mkdtemp,mkdir,writeFile,rm}from"node:fs/promises";import{tmpdir}from"node:os";import{join}from"node:path";import type{SkillLoader}from"../plugins/skill-loader.js";import type{McpServerConfig}from"../mcp/types.js";import type{McpConnectionManager}from"../mcp/connection-manager.js";import type{McpRouteHint}from"../mcp/bindings.js";
export interface CodexExecutionInput{prompt:string;skills?:string[];authorizedCapabilities?:string[];environment?:"test"|"staging"|"production";mcpRouting?:McpRouteHint[];signal?:AbortSignal;onDelta?:(content:string)=>void;}
export interface CodexExecutionResult{content:string;exitCode:number;events:number;stderr:string;}
const quote=(value:string)=>JSON.stringify(value);
export function buildCodexToml(configs:McpServerConfig[],manager:McpConnectionManager,authorizedCapabilities:string[]=[],environment:"test"|"staging"|"production"|"unknown"="unknown",mcpRouting?:McpRouteHint[]):string{
 const sections:string[]=[];
 const candidates=configs.filter(item=>item.enabled);
 const routeServers=new Map<string,Set<string>>();
 for(const route of mcpRouting??[]){const set=routeServers.get(route.capability)??new Set<string>();set.add(route.server);routeServers.set(route.capability,set);}
 const capabilityOwners=new Map<string,Set<string>>();
 for(const config of candidates){try{for(const tool of manager.listTools(config.id)){const owners=capabilityOwners.get(tool.capability)??new Set<string>();owners.add(config.id);capabilityOwners.set(tool.capability,owners);}}catch{}}
 for(const config of candidates){
  let discovered:Array<{name:string;capability:string}>=[];
  try{discovered=manager.listTools(config.id).map(tool=>({name:tool.name,capability:tool.capability}));}catch{continue;}
  const allowed=discovered.filter(tool=>authorizedCapabilities.includes(tool.capability)&&
   (environment!=="production"||(config.productionReadOnlyTools??[]).includes(tool.name))&&
   (mcpRouting ? (routeServers.get(tool.capability)?.has(config.id)??false) : (capabilityOwners.get(tool.capability)?.size??0)<=1)).map(tool=>tool.name);
  if(!allowed.length)continue;
  sections.push("[mcp_servers."+quote(config.id)+"]");
  if(config.transport==="streamable-http"&&config.url){sections.push("url = "+quote(config.url));if(config.auth?.bearerTokenEnvVar)sections.push("bearer_token_env_var = "+quote(config.auth.bearerTokenEnvVar));}
  else if(config.transport==="stdio"&&config.command){sections.push("command = "+quote(config.command));sections.push("args = ["+(config.args??[]).map(quote).join(", ")+"]");if(config.cwd)sections.push("cwd = "+quote(config.cwd));if(config.envVars?.length)sections.push("env_vars = ["+config.envVars.map(quote).join(", ")+"]");}
  sections.push("enabled_tools = ["+allowed.map(quote).join(", ")+"]");
 }
 return sections.join("\n\n");
}
export class CodexCliAdapter{
 constructor(private skills:SkillLoader,private configs:McpServerConfig[],private mcp:McpConnectionManager,private command=process.env.CODEX_CLI_PATH??"codex",private model?:string){}
 async execute(input:CodexExecutionInput):Promise<CodexExecutionResult>{
  if(!input.prompt.trim())throw new Error("Codex prompt is required");
  if(input.environment==="production"&&!input.skills?.length)throw new Error("Production Codex execution requires explicit Skills");
  const root=await mkdtemp(join(tmpdir(),"aether-codex-"));
  try{
   const ids=input.skills??[];
   for(const id of ids){const skill=await this.skills.load(id);const dir=join(root,".agents","skills",id);await mkdir(dir,{recursive:true});await writeFile(join(dir,"SKILL.md"),skill.content,{mode:0o600});}
   const codexDir=join(root,".codex");await mkdir(codexDir,{recursive:true});
   const toml=buildCodexToml(this.configs,this.mcp,input.authorizedCapabilities??[],input.environment??"unknown",input.mcpRouting);
   await writeFile(join(codexDir,"config.toml"),toml,{mode:0o600});
   const guide=["Use relevant installed project Skills.","Only use MCP tools enabled for the Agent's granted Skill capabilities.","This task is read-only. Do not modify files, configuration or remote systems.","Separate confirmed evidence, hypotheses and verification steps.","Never claim a tool was called unless its result is present.",...ids.map(id=>"Use Skill: "+id)].join("\n");
   await writeFile(join(root,"AGENTS.md"),guide+"\n",{mode:0o600});
   return await new Promise<CodexExecutionResult>((resolve,reject)=>{
    const args=["exec","--json","--sandbox","read-only","--skip-git-repo-check","--trust","--cd",root];if(this.model)args.push("--model",this.model);args.push("-");const child=spawn(this.command,args,{cwd:root,env:process.env,stdio:["pipe","pipe","pipe"]});
    let stdout="",stderr="",events=0;const abort=()=>child.kill("SIGTERM");
    if(input.signal?.aborted){reject(new DOMException("Codex execution cancelled","AbortError"));return;}
    input.signal?.addEventListener("abort",abort,{once:true});child.stdout.setEncoding("utf8");child.stderr.setEncoding("utf8");child.stdout.on("data",(chunk:string)=>stdout+=chunk);child.stderr.on("data",(chunk:string)=>stderr+=chunk);
    child.on("error",error=>{input.signal?.removeEventListener("abort",abort);reject(new Error(error.message.includes("ENOENT")?"Codex CLI was not found. Install it on the Aether host and set CODEX_CLI_PATH if needed.":error.message));});
    child.on("close",code=>{input.signal?.removeEventListener("abort",abort);if(input.signal?.aborted){reject(new DOMException("Codex execution cancelled","AbortError"));return;}const messages:string[]=[];for(const line of stdout.split("\n")){try{const event=JSON.parse(line) as {type?:string;item?:{type?:string;text?:string;server?:string;server_name?:string;tool?:string;tool_name?:string;name?:string;arguments?:unknown;input?:unknown;status?:string}};events++;if(event.item?.type==="agent_message"&&event.item.text)messages.push(event.item.text);if(event.item?.type==="mcp_tool_call"){const item=event.item,server=item.server??item.server_name??"codex",tool=item.tool??item.tool_name??item.name??"unknown";this.mcp.recordExternalAudit(server,tool,item.arguments??item.input??{},input.environment??"unknown",item.status==="failed"||event.type==="item.failed"?"error":"success");}}catch{}}if(code!==0){const hint=/not logged in|login required|unauthorized|authentication/i.test(stderr)?" Run 'codex login' as the same OS user that runs Aether. ":" ";reject(new Error("Codex execution failed (exit "+code+")."+hint+stderr.slice(-1800)));return;}const content=messages.at(-1)??stdout.trim();if(content)input.onDelta?.(content);resolve({content,exitCode:code??0,events,stderr:stderr.slice(-2000)});});
    child.stdin.end(guide+"\n\nUser task:\n"+input.prompt);
   });
  }finally{await rm(root,{recursive:true,force:true});}
 }
}

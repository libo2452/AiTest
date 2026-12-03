import type{SkillLoader}from"./skill-loader.js";import type{McpServerConfig}from"../mcp/types.js";
export async function buildCodexPluginFiles(skills:SkillLoader,configs:McpServerConfig[]):Promise<Record<string,string>>{
 const root="plugins/aether-diagnostic/",files:Record<string,string>={};
 files[root+"plugin.json"]=JSON.stringify({"$schema":"https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",name:"aether-diagnostic",version:"0.1.0",description:"Aether Agent incident diagnosis Skills and MCP integrations.",extensions:{"com.openai":{onboardingSkill:"./skills/incident/test-incident/SKILL.md",interface:{displayName:"Aether Diagnostics",shortDescription:"Evidence-based application incident diagnosis",longDescription:"Shared Spring Boot, log and incident diagnosis Skills with configurable MCP integrations.",developerName:"Aether Agent",category:"Developer Tools",capabilities:["Read logs","Inspect traces","Review deployed source"]}}}},null,2);
 const mcpServers:Record<string,unknown>={};
 for(const config of configs.filter(item=>item.enabled)){
  if(config.transport==="streamable-http"&&config.url){
   let url:string;try{const parsed=new URL(config.url);parsed.username="";parsed.password="";parsed.search="";parsed.hash="";url=parsed.toString();}catch{continue;}
   mcpServers[config.id]={type:"streamable-http",url,...(config.auth?.bearerTokenEnvVar?{extensions:{"com.openai":{auth:{type:"api_key",headerScheme:"bearer"}}}}:{})};
  }else if(config.transport==="stdio"&&config.command){
   mcpServers[config.id]={type:"stdio",command:config.command,args:config.args??[],...(config.cwd?{cwd:config.cwd}:{}),...(config.envVars?.length?{env_vars:config.envVars}:{})};
  }
 }
 files[root+"mcp.json"]=JSON.stringify({"$schema":"https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",mcpServers},null,2);
 for(const id of await skills.list()){const skill=await skills.load(id);files[root+"skills/"+id+"/SKILL.md"]=skill.content;}
 files[root+"README.md"]="# Aether Diagnostics Plugin\n\nInstall this Agent Plugin in Codex. Shared Skills are bundled under skills/ and MCP connections are declared in mcp.json. No credentials are included. Complete MCP authentication in the host after installation. For production, configure server-side read-only credentials and tool restrictions; the exported plugin does not independently enforce Aether runtime policies.\n";
 files[".agents/plugins/marketplace.json"]=JSON.stringify({name:"aether-local",interface:{displayName:"Aether Local Plugins"},plugins:[{name:"aether-diagnostic",source:{source:"local",path:"./plugins/aether-diagnostic"},policy:{installation:"AVAILABLE",authentication:"ON_INSTALL"},category:"Developer Tools"}]},null,2);
 return files;
}

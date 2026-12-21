import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { McpConnectionManager } from "./connection-manager.js";
import { PluginRegistry } from "../plugins/registry.js";
import { registerMcpPlugins } from "../plugins/mcp-plugin-bridge.js";
import { WorkflowEngine } from "../workflows/engine.js";
test("stdio demo MCP connects, discovers tools, rejects direct log access and allows workflow Skill-authorized queries",async()=>{
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE mcp_audit_logs(id TEXT PRIMARY KEY,server_id TEXT NOT NULL,tool_name TEXT NOT NULL,capability TEXT,environment TEXT,arguments_json TEXT NOT NULL,result_json TEXT,status TEXT NOT NULL,duration_ms INTEGER NOT NULL,error TEXT,created_at TEXT NOT NULL)");
 const manager=new McpConnectionManager([{id:"demo-logs",name:"Demo logs",enabled:true,transport:"stdio",command:"pnpm",args:["exec","tsx","src/mcp/demo-logs-server.ts"],cwd:process.cwd(),capabilities:{"log.search":"search_logs","log.record":"get_log_record"},productionReadOnlyTools:["search_logs","get_log_record"]}],db);
 try {
  const status=await manager.connect("demo-logs");
  assert.equal(status.status,"connected"); assert.equal(status.tools,2);
  const registry=new PluginRegistry(); assert.equal(registerMcpPlugins(registry,manager),2);
  const context={environment:"test" as const,mode:"automatic" as const};
  await assert.rejects(()=>manager.callCapability("log.search",{query:"7f3a9c2d1e4b5a6f"},context),/load the logging.*Skill/);
  await assert.rejects(()=>registry.execute("log.search",{message:"7f3a9c2d1e4b5a6f"},context),/load the logging.*Skill/);
  assert.equal((manager.audit(10) as unknown[]).length,0);
  const workflow=await new WorkflowEngine().execute({id:"skill-gated-log-query",name:"Skill gated log query",trigger:{intents:["test_incident"]},steps:[{id:"load-log-skill",type:"skill",skill:"logging/log-analysis"},{id:"search-logs",type:"plugin",capability:"log.search"},{id:"report",type:"agent",agent:"test"}]}, "7f3a9c2d1e4b5a6f",{
   plugins:registry,
   skills:{async load(id:string){return{id,capabilities:["log.search","log.record"],content:"Log analysis instructions"};}} as any,
   context,
   async agentExecutor(){return "report";}
  });
  assert.equal(workflow.status,"completed");
  assert.match(JSON.stringify(workflow.outputs["search-logs"]),/Failed to create order/);
  const audits=manager.audit(10) as Array<{tool_name:string;status:string;result_json:string|null}>;
  assert.equal(audits.length,1); assert.equal(audits[0]?.tool_name,"search_logs"); assert.equal(audits[0]?.status,"success"); assert.match(audits[0]?.result_json??"",/Failed to create order/);
 } finally { await manager.disconnect("demo-logs"); db.close(); }
});

import { Hono } from "hono";
import { z } from "zod";
import { ConfigurableModelProvider } from "../providers/configurable-model.js";
import { AgentRuntime } from "../core/runtime.js";
import { ToolRegistry } from "../core/tool-registry.js";
import { defaultAgent } from "../agents/default.js";
import { calculatorTool } from "../tools/calculator.js";
import { retrieveContext } from "../core/retrieval.js";
import { currentUserId } from "../middleware/auth.js";
import { db, id, now } from "../storage/database.js";

const model = new ConfigurableModelProvider();
const tools = new ToolRegistry(); tools.register(calculatorTool);
const runtime = new AgentRuntime(model, tools);
export const taskRoutes = new Hono();
const taskRow = (taskId: string, userId: string) => db.prepare("SELECT * FROM tasks WHERE id=? AND user_id=?").get(taskId,userId) as any;
const stepsFor = (taskId: string) => db.prepare("SELECT * FROM task_steps WHERE task_id=? ORDER BY ordinal").all(taskId) as any[];

taskRoutes.get("/tasks", c => {
 const userId=currentUserId(c);
 return c.json({tasks:db.prepare("SELECT * FROM tasks WHERE user_id=? ORDER BY created_at DESC LIMIT 50").all(userId)});
});
taskRoutes.get("/tasks/:id", c => {
 const task=taskRow(c.req.param("id"),currentUserId(c));
 if(!task)return c.json({error:"Task not found"},404);
 return c.json({task,steps:stepsFor(String(task.id))});
});
taskRoutes.post("/tasks", async c => {
 const parsed=z.object({goal:z.string().trim().min(3).max(5000)}).safeParse(await c.req.json().catch(()=>null));
 if(!parsed.success)return c.json({error:"请输入有效任务目标"},400);
 try {
  const response=await model.chat({messages:[
   {role:"system",content:"你是任务规划器。将用户目标拆成可执行的 2 到 8 个有序步骤。只输出 JSON，不要 Markdown，格式：{\"steps\":[{\"title\":\"简短标题\",\"instruction\":\"给 Agent 的明确执行指令\"}]}。步骤必须具体、可验证，不要声称拥有未提供的外部能力。"},
   {role:"user",content:parsed.data.goal}
  ]});
  const raw=response.choices[0]?.message.content??"";
  const json=raw.replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"").trim();
  const plan=z.object({steps:z.array(z.object({title:z.string().min(1).max(120),instruction:z.string().min(1).max(2000)})).min(2).max(8)}).parse(JSON.parse(json));
  const taskId=id(),ts=now(),userId=currentUserId(c);
  db.prepare("INSERT INTO tasks(id,user_id,goal,status,created_at,updated_at) VALUES(?,?,?,'planned',?,?)").run(taskId,userId,parsed.data.goal,ts,ts);
  const insert=db.prepare("INSERT INTO task_steps(id,task_id,ordinal,title,instruction,status) VALUES(?,?,?,?,?,'pending')");
  for(const [index,step] of plan.steps.entries())insert.run(id(),taskId,index+1,step.title,step.instruction);
  return c.json({task:taskRow(taskId,userId),steps:stepsFor(taskId)},201);
 } catch(error) { return c.json({error:error instanceof Error?error.message:"任务规划失败"},502); }
});
async function executeRemaining(taskId:string,userId:string) {
 const task=taskRow(taskId,userId);
 if(!task)throw new Error("Task not found");
 if(task.status==="running")throw new Error("Task is already running");
 db.prepare("UPDATE tasks SET status='running',updated_at=? WHERE id=?").run(now(),taskId);
 const steps=stepsFor(taskId);
 for(const step of steps) {
  if(step.status==="completed")continue;
  const started=now();
  db.prepare("UPDATE task_steps SET status='running',error=NULL,started_at=?,finished_at=NULL WHERE id=?").run(started,step.id);
  try {
   let context="";
   try { context=await retrieveContext(userId,String(task.goal)+"\n"+String(step.instruction)); } catch {}
   const result=await runtime.run(defaultAgent,String(step.instruction),[],context);
   db.prepare("UPDATE task_steps SET status='completed',result=?,error=NULL,finished_at=? WHERE id=?").run(result.content,now(),step.id);
  } catch(error) {
   const message=error instanceof Error?error.message:"Step execution failed";
   db.prepare("UPDATE task_steps SET status='failed',error=?,finished_at=? WHERE id=?").run(message,now(),step.id);
   db.prepare("UPDATE tasks SET status='failed',updated_at=? WHERE id=?").run(now(),taskId);
   return {task:taskRow(taskId,userId),steps:stepsFor(taskId)};
  }
 }
 const summary=stepsFor(taskId).map((s:any)=>s.title+": "+(s.result??s.error??"")).join("\n");
 db.prepare("UPDATE tasks SET status='completed',summary=?,updated_at=? WHERE id=?").run(summary,now(),taskId);
 return {task:taskRow(taskId,userId),steps:stepsFor(taskId)};
}
taskRoutes.post("/tasks/:id/execute",async c=>{
 const task=taskRow(c.req.param("id"),currentUserId(c));
 if(!task)return c.json({error:"Task not found"},404);
 try{return c.json(await executeRemaining(String(task.id),currentUserId(c)));}catch(error){return c.json({error:error instanceof Error?error.message:"Execution failed"},409);}
});
taskRoutes.post("/tasks/:id/retry",async c=>{
 const task=taskRow(c.req.param("id"),currentUserId(c));
 if(!task)return c.json({error:"Task not found"},404);
 if(task.status!=="failed")return c.json({error:"只有失败的任务可以重试"},409);
 return c.json(await executeRemaining(String(task.id),currentUserId(c)));
});

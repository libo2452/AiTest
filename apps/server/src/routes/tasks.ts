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

const model=new ConfigurableModelProvider();
const tools=new ToolRegistry();tools.register(calculatorTool);
const runtime=new AgentRuntime(model,tools);
export const taskRoutes=new Hono();
const taskRow=(taskId:string,userId:string)=>db.prepare("SELECT * FROM tasks WHERE id=? AND user_id=?").get(taskId,userId) as any;
const stepsFor=(taskId:string)=>db.prepare("SELECT * FROM task_steps WHERE task_id=? ORDER BY ordinal").all(taskId) as any[];
const snapshot=(taskId:string,userId:string)=>({task:taskRow(taskId,userId),steps:stepsFor(taskId)});
taskRoutes.get("/tasks",c=>c.json({tasks:db.prepare("SELECT * FROM tasks WHERE user_id=? ORDER BY created_at DESC LIMIT 50").all(currentUserId(c))}));
taskRoutes.get("/tasks/:id",c=>{const t=taskRow(c.req.param("id"),currentUserId(c));return t?c.json(snapshot(String(t.id),currentUserId(c))):c.json({error:"Task not found"},404);});
taskRoutes.post("/tasks",async c=>{
 const parsed=z.object({goal:z.string().trim().min(3).max(5000)}).safeParse(await c.req.json().catch(()=>null));
 if(!parsed.success)return c.json({error:"请输入有效任务目标"},400);
 try{
  const response=await model.chat({messages:[
   {role:"system",content:"你是任务规划器。将目标拆成 2 到 8 个有序步骤。只输出 JSON：{\"steps\":[{\"title\":\"标题\",\"instruction\":\"执行指令\",\"requiresApproval\":false}]}。requiresApproval 必须对以下步骤设为 true：涉及删除/覆盖数据、发送消息或发布内容、支付或交易、修改权限/安全配置、部署到生产环境、对外提交不可逆操作。纯分析、读取和草拟设为 false。不要规划未提供能力的操作。"},
   {role:"user",content:parsed.data.goal}
  ]});
  const raw=response.choices[0]?.message.content??"";
  const json=raw.replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"").trim();
  const plan=z.object({steps:z.array(z.object({title:z.string().min(1).max(120),instruction:z.string().min(1).max(2000),requiresApproval:z.boolean().default(false)})).min(2).max(8)}).parse(JSON.parse(json));
  const taskId=id(),ts=now(),userId=currentUserId(c);
  db.prepare("INSERT INTO tasks(id,user_id,goal,status,created_at,updated_at) VALUES(?,?,?,'planned',?,?)").run(taskId,userId,parsed.data.goal,ts,ts);
  const insert=db.prepare("INSERT INTO task_steps(id,task_id,ordinal,title,instruction,status,requires_approval,approved) VALUES(?,?,?, ?,?,'pending',?,?)");
  for(const [i,s] of plan.steps.entries())insert.run(id(),taskId,i+1,s.title,s.instruction,s.requiresApproval?1:0,s.requiresApproval?0:1);
  return c.json(snapshot(taskId,userId),201);
 }catch(e){return c.json({error:e instanceof Error?e.message:"任务规划失败"},502);}
});
async function executeRemaining(taskId:string,userId:string){
 const task=taskRow(taskId,userId);if(!task)throw Error("Task not found");
 if(task.status==="running")throw Error("Task is already running");
 db.prepare("UPDATE tasks SET status='running',pause_requested=0,cancel_requested=0,updated_at=? WHERE id=?").run(now(),taskId);
 for(const step of stepsFor(taskId)){
  const control=taskRow(taskId,userId);
  if(control.cancel_requested){db.prepare("UPDATE tasks SET status='cancelled',updated_at=? WHERE id=?").run(now(),taskId);return snapshot(taskId,userId);}
  if(control.pause_requested){db.prepare("UPDATE tasks SET status='paused',updated_at=? WHERE id=?").run(now(),taskId);return snapshot(taskId,userId);}
  if(step.status==="completed")continue;
  if(step.requires_approval&&!step.approved){db.prepare("UPDATE tasks SET status='awaiting_approval',updated_at=? WHERE id=?").run(now(),taskId);return snapshot(taskId,userId);}
  db.prepare("UPDATE task_steps SET status='running',error=NULL,started_at=?,finished_at=NULL WHERE id=?").run(now(),step.id);
  try{
   let context="";try{context=await retrieveContext(userId,String(task.goal)+"\n"+String(step.instruction));}catch{}
   const result=await runtime.run(defaultAgent,String(step.instruction),[],context);
   db.prepare("UPDATE task_steps SET status='completed',result=?,error=NULL,finished_at=? WHERE id=?").run(result.content,now(),step.id);
  }catch(e){
   const message=e instanceof Error?e.message:"Step execution failed";
   db.prepare("UPDATE task_steps SET status='failed',error=?,finished_at=? WHERE id=?").run(message,now(),step.id);
   db.prepare("UPDATE tasks SET status='failed',updated_at=? WHERE id=?").run(now(),taskId);
   return snapshot(taskId,userId);
  }
 }
 const summary=stepsFor(taskId).map(s=>s.title+": "+(s.result??s.error??"")).join("\n");
 db.prepare("UPDATE tasks SET status='completed',summary=?,updated_at=? WHERE id=?").run(summary,now(),taskId);
 return snapshot(taskId,userId);
}
taskRoutes.post("/tasks/:id/execute",async c=>{const t=taskRow(c.req.param("id"),currentUserId(c));if(!t)return c.json({error:"Task not found"},404);try{return c.json(await executeRemaining(String(t.id),currentUserId(c)));}catch(e){return c.json({error:e instanceof Error?e.message:"Execution failed"},409);}});
taskRoutes.post("/tasks/:id/retry",async c=>{const t=taskRow(c.req.param("id"),currentUserId(c));if(!t)return c.json({error:"Task not found"},404);if(t.status!=="failed")return c.json({error:"只有失败的任务可以重试"},409);return c.json(await executeRemaining(String(t.id),currentUserId(c)));});
taskRoutes.post("/tasks/:id/pause",c=>{const t=taskRow(c.req.param("id"),currentUserId(c));if(!t)return c.json({error:"Task not found"},404);if(t.status!=="running")return c.json({error:"任务当前未运行"},409);db.prepare("UPDATE tasks SET pause_requested=1,updated_at=? WHERE id=?").run(now(),t.id);return c.json(snapshot(String(t.id),currentUserId(c)));});
taskRoutes.post("/tasks/:id/cancel",c=>{const t=taskRow(c.req.param("id"),currentUserId(c));if(!t)return c.json({error:"Task not found"},404);if(["completed","cancelled"].includes(t.status))return c.json({error:"任务已结束"},409);db.prepare("UPDATE tasks SET cancel_requested=1,updated_at=? WHERE id=?").run(now(),t.id);if(t.status!=="running")db.prepare("UPDATE tasks SET status='cancelled',updated_at=? WHERE id=?").run(now(),t.id);return c.json(snapshot(String(t.id),currentUserId(c)));});
taskRoutes.post("/tasks/:id/steps/:stepId/approval",async c=>{
 const userId=currentUserId(c),t=taskRow(c.req.param("id"),userId);if(!t)return c.json({error:"Task not found"},404);
 const step=db.prepare("SELECT * FROM task_steps WHERE id=? AND task_id=?").get(c.req.param("stepId"),t.id) as any;
 if(!step)return c.json({error:"Step not found"},404);
 if(!step.requires_approval||step.status!=="pending"||t.status!=="awaiting_approval")return c.json({error:"当前步骤不需要审批或状态已变化"},409);
 const body=z.object({approved:z.boolean(),reason:z.string().max(1000).optional()}).safeParse(await c.req.json().catch(()=>null));
 if(!body.success)return c.json({error:"审批参数无效"},400);
 if(body.data.approved)db.prepare("UPDATE task_steps SET approved=1 WHERE id=?").run(step.id);
 else{db.prepare("UPDATE task_steps SET status='rejected',error=? ,finished_at=? WHERE id=?").run(body.data.reason??"用户拒绝执行",now(),step.id);db.prepare("UPDATE tasks SET status='cancelled',updated_at=? WHERE id=?").run(now(),t.id);}
 db.prepare("INSERT INTO events(id,type,payload,created_at) VALUES(?,?,?,?)").run(id(),"task.approval",JSON.stringify({taskId:t.id,stepId:step.id,approved:body.data.approved,reason:body.data.reason??null,userId}),now());
 return c.json(snapshot(String(t.id),userId));
});

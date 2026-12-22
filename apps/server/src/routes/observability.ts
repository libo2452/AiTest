import{Hono}from"hono";
import{db}from"../storage/database.js";
import{events}from"../storage/repositories.js";
import{currentUserId}from"../middleware/auth.js";
export const observabilityRoutes=new Hono();
observabilityRoutes.get("/events",c=>c.json({events:events.list(c.req.query("sessionId"),currentUserId(c))}));
observabilityRoutes.get("/overview",c=>{
 const userId=currentUserId(c),since=new Date(Date.now()-24*60*60*1000).toISOString();
 const count=(sql:string,...params:any[])=>Number((db.prepare(sql).get(...params) as {count:number}).count??0);
 const grouped=(sql:string,...params:any[])=>db.prepare(sql).all(...params) as Array<{status:string;count:number}>;
 const metrics={
  sessions:count("SELECT COUNT(*) AS count FROM sessions WHERE user_id IS ?",userId),
  messages:count("SELECT COUNT(*) AS count FROM messages m JOIN sessions s ON s.id=m.session_id WHERE s.user_id IS ?",userId),
  runs24h:count("SELECT COUNT(*) AS count FROM runs r JOIN sessions s ON s.id=r.session_id WHERE s.user_id IS ? AND r.started_at>=?",userId,since),
  failedRuns24h:count("SELECT COUNT(*) AS count FROM runs r JOIN sessions s ON s.id=r.session_id WHERE s.user_id IS ? AND r.status='failed' AND r.started_at>=?",userId,since),
  documents:count("SELECT COUNT(*) AS count FROM documents WHERE user_id IS ?",userId),
  memories:count("SELECT COUNT(*) AS count FROM memories WHERE user_id IS ? AND archived_at IS NULL AND (expires_at IS NULL OR expires_at>?)",userId,new Date().toISOString()),
  workflowJobs:count("SELECT COUNT(*) AS count FROM workflow_jobs WHERE user_id=?",userId),
  activeWorkflowJobs:count("SELECT COUNT(*) AS count FROM workflow_jobs WHERE user_id=? AND status IN ('queued','retrying','running')",userId),
  failedWorkflowJobs:count("SELECT COUNT(*) AS count FROM workflow_jobs WHERE user_id=? AND status='failed'",userId),
  vectorRebuilds:count("SELECT COUNT(*) AS count FROM vector_rebuild_jobs WHERE user_id=?",userId),
  activeVectorRebuilds:count("SELECT COUNT(*) AS count FROM vector_rebuild_jobs WHERE user_id=? AND status IN ('queued','running')",userId),
  deployments:count("SELECT COUNT(*) AS count FROM deployment_runs WHERE user_id=?",userId),
  activeDeployments:count("SELECT COUNT(*) AS count FROM deployment_runs WHERE user_id=? AND status IN (\'planned\',\'submitting\',\'submitted\',\'running\',\'awaiting_approval\')",userId),
  failedDeployments:count("SELECT COUNT(*) AS count FROM deployment_runs WHERE user_id=? AND status=\'failed\'",userId),
  mcpCalls24h:count("SELECT COUNT(*) AS count FROM mcp_audit_logs WHERE created_at>=?",since)
 };
 const workflowByStatus=grouped("SELECT status,COUNT(*) AS count FROM workflow_jobs WHERE user_id=? GROUP BY status",userId);
 const deploymentByStatus=grouped("SELECT status,COUNT(*) AS count FROM deployment_runs WHERE user_id=? GROUP BY status",userId);
 const recentEvents=db.prepare("SELECT e.id,e.run_id,e.type,e.payload,e.created_at,s.title AS session_title FROM events e JOIN sessions s ON s.id=e.session_id WHERE s.user_id IS ? ORDER BY e.created_at DESC LIMIT 15").all(userId) as Array<Record<string,unknown>>;
 const failures=db.prepare("SELECT e.id,e.run_id,e.type,e.payload,e.created_at,s.title AS session_title FROM events e JOIN sessions s ON s.id=e.session_id WHERE s.user_id IS ? AND (e.type='run.failed' OR e.type='workflow.step.failed') ORDER BY e.created_at DESC LIMIT 10").all(userId) as Array<Record<string,unknown>>;
 return c.json({generatedAt:new Date().toISOString(),metrics,workflowByStatus,deploymentByStatus,recentEvents:recentEvents.map(row=>({...row,payload:JSON.parse(String(row.payload??"{}"))})),failures:failures.map(row=>({...row,payload:JSON.parse(String(row.payload??"{}"))}))});
});

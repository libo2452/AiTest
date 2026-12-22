import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
const filename=resolve(process.env.DATABASE_PATH??"data/aether.db");mkdirSync(dirname(filename),{recursive:true});export const db=new DatabaseSync(filename);
db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY,applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,name TEXT,avatar_url TEXT,provider TEXT,provider_id TEXT,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,user_id TEXT,agent_id TEXT NOT NULL,channel TEXT NOT NULL DEFAULT 'web',title TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,role TEXT NOT NULL,content TEXT NOT NULL,metadata TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id,created_at);
CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES sessions(id),agent_id TEXT NOT NULL,status TEXT NOT NULL,steps INTEGER NOT NULL DEFAULT 0,tool_calls INTEGER NOT NULL DEFAULT 0,error TEXT,started_at TEXT NOT NULL,finished_at TEXT);
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,run_id TEXT REFERENCES runs(id),session_id TEXT REFERENCES sessions(id),type TEXT NOT NULL,payload TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memories(id TEXT PRIMARY KEY,user_id TEXT,content TEXT NOT NULL,category TEXT NOT NULL DEFAULT 'general',source_session_id TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,user_id TEXT,name TEXT NOT NULL,mime_type TEXT,content TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'ready',created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chunks(id TEXT PRIMARY KEY,document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,content TEXT NOT NULL,ordinal INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_states(state TEXT PRIMARY KEY,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS service_registry(id TEXT PRIMARY KEY,definition TEXT NOT NULL,updated_at TEXT NOT NULL,deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS agent_profiles(id TEXT PRIMARY KEY,definition TEXT NOT NULL,updated_at TEXT NOT NULL,deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,user_id TEXT,goal TEXT NOT NULL,status TEXT NOT NULL,summary TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,pause_requested INTEGER NOT NULL DEFAULT 0,cancel_requested INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS task_steps(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,ordinal INTEGER NOT NULL,title TEXT NOT NULL,instruction TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',result TEXT,error TEXT,started_at TEXT,finished_at TEXT);
CREATE TABLE IF NOT EXISTS mcp_audit_logs(id TEXT PRIMARY KEY,server_id TEXT NOT NULL,tool_name TEXT NOT NULL,capability TEXT,environment TEXT,arguments_json TEXT NOT NULL,status TEXT NOT NULL,duration_ms INTEGER NOT NULL,error TEXT,created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_mcp_audit_created ON mcp_audit_logs(created_at DESC);
CREATE TABLE IF NOT EXISTS channel_inbox(channel TEXT NOT NULL,message_id TEXT NOT NULL,received_at TEXT NOT NULL,payload TEXT NOT NULL DEFAULT '{}',status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,last_error TEXT,processed_at TEXT,PRIMARY KEY(channel,message_id));
CREATE TABLE IF NOT EXISTS channel_conversations(channel TEXT NOT NULL,external_user_id TEXT NOT NULL,session_id TEXT NOT NULL,context_token TEXT,updated_at TEXT NOT NULL,PRIMARY KEY(channel,external_user_id));
CREATE TABLE IF NOT EXISTS triggers(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,name TEXT NOT NULL,type TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,workflow_id TEXT NOT NULL,definition TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_triggers_due ON triggers(type,enabled);
CREATE TABLE IF NOT EXISTS trigger_runs(id TEXT PRIMARY KEY,trigger_id TEXT NOT NULL REFERENCES triggers(id) ON DELETE CASCADE,execution_key TEXT NOT NULL,status TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,input_snapshot TEXT NOT NULL DEFAULT '{}',workflow_run_id TEXT,result TEXT,error TEXT,started_at TEXT,finished_at TEXT,created_at TEXT NOT NULL,UNIQUE(trigger_id,execution_key));
CREATE INDEX IF NOT EXISTS idx_trigger_runs_trigger ON trigger_runs(trigger_id,created_at DESC);
CREATE TABLE IF NOT EXISTS working_memories(session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,user_id TEXT NOT NULL,content TEXT NOT NULL DEFAULT '{}',updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_working_memories_user ON working_memories(user_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS session_memories(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,summary TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_session_memories_user ON session_memories(user_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS memory_suggestions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,session_id TEXT,content TEXT NOT NULL,category TEXT NOT NULL DEFAULT 'general',status TEXT NOT NULL DEFAULT 'pending',duplicate_memory_id TEXT,created_at TEXT NOT NULL,reviewed_at TEXT); 
CREATE INDEX IF NOT EXISTS idx_memory_suggestions_user_status ON memory_suggestions(user_id,status,created_at DESC);`);
const ensureColumn=(table:string,column:string,definition:string)=>{const columns=db.prepare("PRAGMA table_info("+table+")").all() as {name:string}[];if(!columns.some(x=>x.name===column))db.exec("ALTER TABLE "+table+" ADD COLUMN "+column+" "+definition);};
ensureColumn("documents","source_format","TEXT");ensureColumn("documents","file_size","INTEGER NOT NULL DEFAULT 0");ensureColumn("documents","parse_warnings","TEXT NOT NULL DEFAULT '[]'");
ensureColumn("memories","importance","INTEGER NOT NULL DEFAULT 3");
ensureColumn("memories","expires_at","TEXT");
ensureColumn("memories","archived_at","TEXT");
ensureColumn("memories","last_accessed_at","TEXT");
db.exec("CREATE TABLE IF NOT EXISTS memory_versions(id TEXT PRIMARY KEY,memory_id TEXT NOT NULL,user_id TEXT NOT NULL,content TEXT NOT NULL,category TEXT NOT NULL,importance INTEGER NOT NULL DEFAULT 3,expires_at TEXT,changed_at TEXT NOT NULL,change_type TEXT NOT NULL DEFAULT 'updated'); CREATE INDEX IF NOT EXISTS idx_memory_versions_memory ON memory_versions(memory_id,changed_at DESC); CREATE INDEX IF NOT EXISTS idx_memories_lifecycle ON memories(user_id,archived_at,expires_at);");
ensureColumn("tasks","pause_requested","INTEGER NOT NULL DEFAULT 0");ensureColumn("tasks","cancel_requested","INTEGER NOT NULL DEFAULT 0");ensureColumn("task_steps","requires_approval","INTEGER NOT NULL DEFAULT 0");ensureColumn("task_steps","approved","INTEGER NOT NULL DEFAULT 0");ensureColumn("channel_inbox","payload","TEXT NOT NULL DEFAULT '{}'");ensureColumn("channel_inbox","status","TEXT NOT NULL DEFAULT 'pending'");ensureColumn("channel_inbox","attempts","INTEGER NOT NULL DEFAULT 0");ensureColumn("channel_inbox","last_error","TEXT");ensureColumn("channel_inbox","processed_at","TEXT");
db.prepare("INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(1,?)").run(new Date().toISOString());export const now=()=>new Date().toISOString();export const id=()=>crypto.randomUUID();

db.exec(`CREATE TABLE IF NOT EXISTS deployment_services(id TEXT PRIMARY KEY,definition TEXT NOT NULL,updated_at TEXT NOT NULL,deleted INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS deployment_runs(id TEXT PRIMARY KEY,idempotency_key TEXT NOT NULL UNIQUE,service_id TEXT NOT NULL,source_type TEXT NOT NULL,source_id TEXT NOT NULL,environment TEXT NOT NULL,branch TEXT NOT NULL,pipeline_id TEXT NOT NULL,status TEXT NOT NULL,external_run_id TEXT,request_json TEXT NOT NULL,response_json TEXT,error TEXT,approval_reason TEXT,approved_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS idx_deployment_runs_created ON deployment_runs(created_at DESC); CREATE INDEX IF NOT EXISTS idx_deployment_runs_service ON deployment_runs(service_id,created_at DESC);`);

ensureColumn("deployment_services","deleted","INTEGER NOT NULL DEFAULT 0");
ensureColumn("deployment_runs","user_id","TEXT");
db.exec("UPDATE deployment_runs SET user_id='local' WHERE user_id IS NULL; CREATE INDEX IF NOT EXISTS idx_deployment_runs_user_created ON deployment_runs(user_id,created_at DESC);");

db.exec("CREATE TABLE IF NOT EXISTS workflow_jobs(id TEXT PRIMARY KEY,run_id TEXT NOT NULL UNIQUE,session_id TEXT NOT NULL REFERENCES sessions(id),user_id TEXT NOT NULL,workflow_id TEXT NOT NULL,message TEXT NOT NULL,environment TEXT NOT NULL,agent_id TEXT,model_id TEXT,status TEXT NOT NULL DEFAULT 'queued',attempts INTEGER NOT NULL DEFAULT 0,error TEXT,result_json TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,started_at TEXT,finished_at TEXT,checkpoint_json TEXT NOT NULL DEFAULT '{}'); CREATE INDEX IF NOT EXISTS idx_workflow_jobs_user ON workflow_jobs(user_id,created_at DESC); CREATE INDEX IF NOT EXISTS idx_workflow_jobs_status ON workflow_jobs(status,created_at);");

ensureColumn("workflow_jobs","checkpoint_json","TEXT NOT NULL DEFAULT '{}'");
ensureColumn("mcp_audit_logs","result_json","TEXT");

db.exec("CREATE TABLE IF NOT EXISTS vector_rebuild_jobs(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'queued',stage TEXT NOT NULL DEFAULT 'queued',processed INTEGER NOT NULL DEFAULT 0,total INTEGER NOT NULL DEFAULT 0,result_json TEXT,error TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,started_at TEXT,finished_at TEXT); CREATE INDEX IF NOT EXISTS idx_vector_rebuild_jobs_user ON vector_rebuild_jobs(user_id,created_at DESC); CREATE INDEX IF NOT EXISTS idx_vector_rebuild_jobs_status ON vector_rebuild_jobs(status,created_at);");

db.exec("CREATE TABLE IF NOT EXISTS webhook_audit_logs(id TEXT PRIMARY KEY,status TEXT NOT NULL,external_user_id TEXT,external_chat_id TEXT,error TEXT,created_at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS idx_webhook_audit_created ON webhook_audit_logs(created_at DESC);");

db.exec("CREATE TABLE IF NOT EXISTS channel_diagnostics(id TEXT PRIMARY KEY,channel TEXT NOT NULL,event TEXT NOT NULL,level TEXT NOT NULL DEFAULT 'info',message TEXT NOT NULL DEFAULT '',details_json TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS idx_channel_diagnostics_channel_created ON channel_diagnostics(channel,created_at DESC); CREATE INDEX IF NOT EXISTS idx_channel_diagnostics_level_created ON channel_diagnostics(level,created_at DESC); CREATE TABLE IF NOT EXISTS deployment_run_events(id TEXT PRIMARY KEY,run_id TEXT NOT NULL REFERENCES deployment_runs(id) ON DELETE CASCADE,type TEXT NOT NULL,payload TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS idx_deployment_run_events_run ON deployment_run_events(run_id,created_at);");

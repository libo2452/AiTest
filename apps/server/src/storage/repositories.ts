import { db, id, now } from "./database.js";

export const sessions = {
  create(input: { userId?: string | null; agentId?: string; channel?: string; title?: string }) {
    const timestamp = now(), sessionId = id();
    db.prepare("INSERT INTO sessions(id,user_id,agent_id,channel,title,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run(sessionId, input.userId ?? null, input.agentId ?? "assistant", input.channel ?? "web", input.title ?? "新对话", timestamp, timestamp);
    return this.get(sessionId)!;
  },
  get(sessionId: string) { return db.prepare("SELECT * FROM sessions WHERE id=?").get(sessionId) as Record<string, unknown> | undefined; },
  list(userId?: string | null) {
    return (userId ? db.prepare("SELECT * FROM sessions WHERE user_id=? ORDER BY updated_at DESC").all(userId) :
      db.prepare("SELECT * FROM sessions ORDER BY updated_at DESC").all()) as Record<string, unknown>[];
  },
  touch(sessionId: string) { db.prepare("UPDATE sessions SET updated_at=? WHERE id=?").run(now(), sessionId); },
};
export const messages = {
  add(sessionId: string, role: string, content: string, metadata: unknown = {}) {
    const row = { id: id(), session_id: sessionId, role, content, metadata: JSON.stringify(metadata), created_at: now() };
    db.prepare("INSERT INTO messages(id,session_id,role,content,metadata,created_at) VALUES(?,?,?,?,?,?)")
      .run(row.id, row.session_id, row.role, row.content, row.metadata, row.created_at);
    sessions.touch(sessionId); return row;
  },
  list(sessionId: string) { return db.prepare("SELECT * FROM messages WHERE session_id=? ORDER BY created_at").all(sessionId); },
};
export const runs = {
  start(sessionId: string, agentId: string) {
    const row = { id: id(), started_at: now() };
    db.prepare("INSERT INTO runs(id,session_id,agent_id,status,started_at) VALUES(?,?,?,'running',?)").run(row.id, sessionId, agentId, row.started_at);
    return row;
  },
  finish(runId: string, result: { steps: number; toolCalls: number }) {
    db.prepare("UPDATE runs SET status='completed',steps=?,tool_calls=?,finished_at=? WHERE id=?").run(result.steps, result.toolCalls, now(), runId);
  },
  fail(runId: string, error: string) { db.prepare("UPDATE runs SET status='failed',error=?,finished_at=? WHERE id=?").run(error, now(), runId); },
  list(sessionId: string) { return db.prepare("SELECT * FROM runs WHERE session_id=? ORDER BY started_at DESC").all(sessionId); },
};
export const events = {
  add(type: string, payload: unknown, sessionId?: string, runId?: string) {
    db.prepare("INSERT INTO events(id,run_id,session_id,type,payload,created_at) VALUES(?,?,?,?,?,?)")
      .run(id(), runId ?? null, sessionId ?? null, type, JSON.stringify(payload), now());
  },
  list(sessionId?: string) {
    return sessionId ? db.prepare("SELECT * FROM events WHERE session_id=? ORDER BY created_at DESC LIMIT 200").all(sessionId) :
      db.prepare("SELECT * FROM events ORDER BY created_at DESC LIMIT 200").all();
  },
};

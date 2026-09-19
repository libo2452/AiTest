import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export type Role = "user" | "assistant" | "system";

export interface Session {
  id: string;
  title: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  opencodeSessionId: string | null;
}

export interface Message {
  id: string;
  sessionId: string;
  role: Role;
  content: string;
  intent?: string | null;
  createdAt: number;
}

export interface Memory {
  id: string;
  sessionId: string | null;
  key: string;
  value: string;
  createdAt: number;
}

interface SessionRow {
  id: string;
  title: string;
  pinned: number;
  created_at: number;
  updated_at: number;
  opencode_session_id: string | null;
}

interface MessageRow {
  id: string;
  session_id: string;
  role: string;
  content: string;
  intent: string | null;
  created_at: number;
}

function mapSession(row: SessionRow): Session {
  return {
    id: row.id,
    title: row.title,
    pinned: Boolean(row.pinned),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    opencodeSessionId: row.opencode_session_id ?? null,
  };
}

function mapMessage(row: MessageRow): Message {
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role as Role,
    content: row.content,
    intent: row.intent,
    createdAt: row.created_at,
  };
}

/**
 * Session CRUD + message persistence used by both slash commands and the Web API.
 */
export class SessionManager {
  constructor(private readonly db: DatabaseSync) {}

  list(): Session[] {
    const rows = this.db
      .prepare(
        "SELECT id, title, pinned, created_at, updated_at, opencode_session_id FROM sessions ORDER BY pinned DESC, updated_at DESC",
      )
      .all() as unknown as SessionRow[];
    return rows.map(mapSession);
  }

  get(id: string): Session | null {
    const row = this.db
      .prepare("SELECT id, title, pinned, created_at, updated_at, opencode_session_id FROM sessions WHERE id = ?")
      .get(id) as unknown as SessionRow | undefined;
    return row ? mapSession(row) : null;
  }

  create(title = "新对话"): Session {
    const now = Date.now();
    const session: Session = {
      id: randomUUID(),
      title,
      pinned: false,
      createdAt: now,
      updatedAt: now,
      opencodeSessionId: null,
    };
    this.db
      .prepare(
        "INSERT INTO sessions (id, title, pinned, created_at, updated_at, opencode_session_id) VALUES (?, ?, 0, ?, ?, NULL)",
      )
      .run(session.id, session.title, session.createdAt, session.updatedAt);
    return session;
  }

  update(id: string, patch: { title?: string; pinned?: boolean }): Session | null {
    const current = this.get(id);
    if (!current) return null;
    const title = patch.title ?? current.title;
    const pinned = patch.pinned ?? current.pinned;
    const updatedAt = Date.now();
    this.db
      .prepare("UPDATE sessions SET title = ?, pinned = ?, updated_at = ? WHERE id = ?")
      .run(title, pinned ? 1 : 0, updatedAt, id);
    return this.get(id);
  }

  bindOpenCodeSession(id: string, opencodeSessionId: string): void {
    this.db
      .prepare("UPDATE sessions SET opencode_session_id = ?, updated_at = ? WHERE id = ?")
      .run(opencodeSessionId, Date.now(), id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
    return Number(result.changes) > 0;
  }

  touch(id: string): void {
    this.db.prepare("UPDATE sessions SET updated_at = ? WHERE id = ?").run(Date.now(), id);
  }

  addMessage(input: { sessionId: string; role: Role; content: string; intent?: string | null }): Message {
    const message: Message = {
      id: randomUUID(),
      sessionId: input.sessionId,
      role: input.role,
      content: input.content,
      intent: input.intent ?? null,
      createdAt: Date.now(),
    };
    this.db
      .prepare(
        "INSERT INTO messages (id, session_id, role, content, intent, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        message.id,
        message.sessionId,
        message.role,
        message.content,
        message.intent ?? null,
        message.createdAt,
      );
    this.touch(input.sessionId);
    return message;
  }

  listMessages(sessionId: string): Message[] {
    const rows = this.db
      .prepare(
        "SELECT id, session_id, role, content, intent, created_at FROM messages WHERE session_id = ? ORDER BY created_at ASC",
      )
      .all(sessionId) as unknown as MessageRow[];
    return rows.map(mapMessage);
  }

  searchAcrossSessions(query: string, limit = 8): Message[] {
    const rows = this.db
      .prepare(
        `SELECT id, session_id, role, content, intent, created_at
         FROM messages
         WHERE content LIKE ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(`%${query}%`, limit) as unknown as MessageRow[];
    return rows.map(mapMessage);
  }

  remember(key: string, value: string, sessionId: string | null = null): Memory {
    const memory: Memory = {
      id: randomUUID(),
      sessionId,
      key,
      value,
      createdAt: Date.now(),
    };
    this.db
      .prepare("INSERT INTO memories (id, session_id, key, value, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(memory.id, memory.sessionId, memory.key, memory.value, memory.createdAt);
    return memory;
  }
}

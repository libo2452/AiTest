import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { SessionManager } from "../src/data/session-manager.ts";

function memoryDb(): SessionManager {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      opencode_session_id TEXT
    );
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      intent TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );
    CREATE TABLE memories (
      id TEXT PRIMARY KEY,
      session_id TEXT,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
  return new SessionManager(db);
}

describe("SessionManager", () => {
  it("creates, lists and deletes sessions", () => {
    const manager = memoryDb();
    const session = manager.create("测试会话");
    assert.equal(manager.list().length, 1);
    manager.addMessage({ sessionId: session.id, role: "user", content: "hello" });
    assert.equal(manager.listMessages(session.id).length, 1);
    assert.equal(manager.delete(session.id), true);
    assert.equal(manager.list().length, 0);
  });

  it("pins sessions to the top", () => {
    const manager = memoryDb();
    const first = manager.create("A");
    const second = manager.create("B");
    manager.update(first.id, { pinned: true });
    assert.equal(manager.list()[0].id, first.id);
    assert.equal(manager.get(second.id)?.pinned, false);
  });
});

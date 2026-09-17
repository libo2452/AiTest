import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { SessionManager } from "../src/data/session-manager.ts";
import { KnowledgeBase } from "../src/services/knowledge.ts";
import { CodegenService } from "../src/services/codegen.ts";
import { LlmClient } from "../src/services/llm.ts";
import { QABot } from "../src/core/qabot.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function createBot(): QABot {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE messages (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL, role TEXT NOT NULL,
      content TEXT NOT NULL, intent TEXT, created_at INTEGER NOT NULL
    );
    CREATE TABLE memories (
      id TEXT PRIMARY KEY, session_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, created_at INTEGER NOT NULL
    );
  `);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qabot-kb-"));
  fs.writeFileSync(path.join(dir, "guide.md"), "# QABot 使用说明\n\n热加载可以监听 plugins 目录。\n");
  return new QABot(new SessionManager(db), new KnowledgeBase(dir), new CodegenService(), new LlmClient(""));
}

async function collect(bot: QABot, sessionId: string, content: string) {
  const events = [];
  let text = "";
  for await (const event of bot.answer(sessionId, content)) {
    events.push(event);
    if (event.type === "delta") text += event.text ?? "";
  }
  return { events, text };
}

describe("QABot.answer", () => {
  it("streams a greeting and persists messages", async () => {
    const bot = createBot();
    const session = bot.createSession();
    const result = await collect(bot, session.id, "你好");
    assert.ok(result.events.some((event) => event.type === "meta"));
    assert.ok(result.events.some((event) => event.type === "done"));
    assert.match(result.text, /QABot/);
    assert.equal(bot.getSession(session.id)?.messages.length, 2);
  });

  it("returns knowledge hits", async () => {
    const bot = createBot();
    const session = bot.createSession();
    const result = await collect(bot, session.id, "热加载怎么用");
    assert.match(result.text, /知识库|热加载/);
  });
});

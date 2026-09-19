import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { SessionManager } from "../src/data/session-manager.ts";
import { KnowledgeBase } from "../src/services/knowledge.ts";
import { OpenCodeClient } from "../src/services/opencode.ts";
import { QABot } from "../src/core/qabot.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

class FakeOpenCode extends OpenCodeClient {
  lastSystem = "";
  constructor(private readonly reply: string) {
    super({ baseUrl: "http://opencode.test" });
  }

  override async health() {
    return { healthy: true, version: "fake" };
  }

  override async createSession(title?: string) {
    return { id: "ses_fake", title };
  }

  override async *promptStream(input: { system?: string }) {
    this.lastSystem = input.system ?? "";
    yield { text: this.reply };
  }
}

function createBot(opencode: OpenCodeClient): QABot {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, opencode_session_id TEXT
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
  return new QABot(new SessionManager(db), new KnowledgeBase(dir), opencode);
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
  it("streams OpenCode replies and binds the remote session", async () => {
    const fake = new FakeOpenCode("hello from opencode");
    const bot = createBot(fake);
    const session = bot.createSession();
    const result = await collect(bot, session.id, "你好");
    assert.ok(result.events.some((event) => event.type === "meta"));
    assert.ok(result.events.some((event) => event.type === "done"));
    assert.equal(result.text, "hello from opencode");
    assert.equal(bot.getSession(session.id)?.session.opencodeSessionId, "ses_fake");
    assert.match(fake.lastSystem, /知识库|热加载|意图/);
  });

  it("keeps slash commands local", async () => {
    const bot = createBot(new FakeOpenCode("should not be used"));
    const session = bot.createSession();
    const result = await collect(bot, session.id, "/help");
    assert.match(result.text, /可用命令/);
  });
});

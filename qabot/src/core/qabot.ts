import type { IntentResult } from "../services/intent.ts";
import { classifyIntent } from "../services/intent.ts";
import type { KnowledgeBase } from "../services/knowledge.ts";
import type { SessionManager, Message, Session } from "../data/session-manager.ts";
import { chunkText } from "../services/llm.ts";
import type { OpenCodeClient } from "../services/opencode.ts";

export interface AnswerEvent {
  type: "meta" | "delta" | "done" | "error";
  sessionId?: string;
  intent?: IntentResult;
  text?: string;
  messageId?: string;
  message?: string;
}

export class QABot {
  constructor(
    private readonly sessions: SessionManager,
    private readonly knowledge: KnowledgeBase,
    private readonly opencode: OpenCodeClient,
  ) {}

  listSessions(): Session[] {
    return this.sessions.list();
  }

  createSession(title?: string): Session {
    return this.sessions.create(title);
  }

  getSession(id: string): { session: Session; messages: Message[] } | null {
    const session = this.sessions.get(id);
    if (!session) return null;
    return { session, messages: this.sessions.listMessages(id) };
  }

  updateSession(id: string, patch: { title?: string; pinned?: boolean }): Session | null {
    return this.sessions.update(id, patch);
  }

  deleteSession(id: string): boolean {
    return this.sessions.delete(id);
  }

  async opencodeHealth() {
    return this.opencode.health();
  }

  async *answer(sessionId: string, content: string): AsyncGenerator<AnswerEvent> {
    if (!this.sessions.get(sessionId)) {
      yield { type: "error", message: `session not found: ${sessionId}` };
      return;
    }

    const command = this.handleCommand(sessionId, content);
    if (command) {
      this.sessions.addMessage({ sessionId, role: "user", content, intent: "command" });
      const saved = this.sessions.addMessage({
        sessionId,
        role: "assistant",
        content: command,
        intent: "command",
      });
      yield { type: "meta", sessionId, intent: classifyIntent(content) };
      for await (const chunk of chunkText(command)) {
        yield { type: "delta", text: chunk.text };
      }
      yield { type: "done", sessionId, messageId: saved.id };
      return;
    }

    const intent = classifyIntent(content);
    this.sessions.addMessage({ sessionId, role: "user", content, intent: intent.type });
    yield { type: "meta", sessionId, intent };

    try {
      const remoteId = await this.ensureOpenCodeSession(sessionId, content);
      const system = this.buildSystemPrompt(content, intent);
      let full = "";
      for await (const chunk of this.opencode.promptStream({
        sessionId: remoteId,
        text: content,
        system,
      })) {
        full += chunk.text;
        yield { type: "delta", text: chunk.text };
      }
      if (!full.trim()) {
        throw new Error("OpenCode 返回了空回复，请检查 serve 进程和模型配置");
      }
      const saved = this.sessions.addMessage({
        sessionId,
        role: "assistant",
        content: full,
        intent: intent.type,
      });
      const current = this.sessions.get(sessionId);
      if (!current?.title || current.title === "新对话") {
        this.sessions.update(sessionId, { title: content.slice(0, 24) });
      }
      yield { type: "done", sessionId, messageId: saved.id };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      yield {
        type: "error",
        message: `${message}。请确认已启动 \`opencode serve\`（默认 http://127.0.0.1:4096）。`,
      };
    }
  }

  private async ensureOpenCodeSession(sessionId: string, content: string): Promise<string> {
    const current = this.sessions.get(sessionId);
    if (current?.opencodeSessionId) return current.opencodeSessionId;
    const created = await this.opencode.createSession(content.slice(0, 24) || "QABot");
    this.sessions.bindOpenCodeSession(sessionId, created.id);
    return created.id;
  }

  private buildSystemPrompt(content: string, intent: IntentResult): string {
    const hits = this.knowledge.search(content);
    const knowledge = hits.length
      ? hits
          .map((hit, index) => `${index + 1}. ${hit.doc.title}\n${hit.snippet}\n来源: ${hit.doc.id}`)
          .join("\n\n")
      : "（本地知识库没有足够匹配的文档）";
    return [
      "你是 QABot，通过 OpenCode Server 回答用户问题。",
      `当前识别意图：${intent.type}（${intent.reason}）`,
      "需要代码时使用 Markdown 代码块并标注语言。",
      "可参考的本地知识库摘录：",
      knowledge,
    ].join("\n");
  }

  private handleCommand(sessionId: string, content: string): string | null {
    const text = content.trim();
    if (!text.startsWith("/")) return null;
    const [cmd, ...rest] = text.split(/\s+/);
    switch (cmd) {
      case "/help":
        return [
          "可用命令：",
          "- `/list` 列出会话",
          "- `/create [标题]` 新建会话",
          "- `/switch <id>` 查看指定会话摘要",
          "- `/pin` / `/unpin` 置顶当前会话",
        ].join("\n");
      case "/list":
        return (
          this.sessions
            .list()
            .map((item) => `${item.pinned ? "[置顶] " : ""}${item.id.slice(0, 8)}  ${item.title}`)
            .join("\n") || "还没有会话。"
        );
      case "/create":
        return `已创建会话 ${this.sessions.create(rest.join(" ") || "新对话").id}`;
      case "/switch":
        if (!rest[0]) return "用法：`/switch <sessionId>`";
        return this.getSession(rest[0])
          ? `已定位会话 ${rest[0]}，当前 ${this.sessions.listMessages(rest[0]).length} 条消息。`
          : `找不到会话 ${rest[0]}`;
      case "/pin":
        this.sessions.update(sessionId, { pinned: true });
        return "当前会话已置顶。";
      case "/unpin":
        this.sessions.update(sessionId, { pinned: false });
        return "已取消置顶。";
      default:
        return `未知命令 ${cmd}，输入 /help 查看帮助。`;
    }
  }
}

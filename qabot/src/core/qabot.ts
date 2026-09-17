import type { IntentResult } from "../services/intent.ts";
import { classifyIntent } from "../services/intent.ts";
import type { KnowledgeBase } from "../services/knowledge.ts";
import type { CodegenService } from "../services/codegen.ts";
import type { SessionManager, Message, Session } from "../data/session-manager.ts";
import { chunkText, type LlmClient } from "../services/llm.ts";

export interface AnswerEvent {
  type: "meta" | "delta" | "done" | "error";
  sessionId?: string;
  intent?: IntentResult;
  text?: string;
  messageId?: string;
  message?: string;
}

export class QABot {
  private pendingSlots = new Map<string, string[]>();

  constructor(
    private readonly sessions: SessionManager,
    private readonly knowledge: KnowledgeBase,
    private readonly codegen: CodegenService,
    private readonly llm: LlmClient,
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
    this.pendingSlots.delete(id);
    return this.sessions.delete(id);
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

    const pending = this.pendingSlots.get(sessionId) ?? [];
    const intent = classifyIntent(content, pending);
    this.sessions.addMessage({ sessionId, role: "user", content, intent: intent.type });
    yield { type: "meta", sessionId, intent };

    const history = this.sessions.listMessages(sessionId).slice(-12);
    let full = "";
    try {
      if (intent.type === "clarify") {
        this.pendingSlots.set(sessionId, intent.missing ?? ["goal"]);
        full = this.clarifyPrompt(content, intent);
      } else {
        this.pendingSlots.delete(sessionId);
        full = await this.composeAnswer(content, intent, history);
      }

      for await (const chunk of this.streamAnswer(full, history, intent)) {
        yield { type: "delta", text: chunk };
      }
      const saved = this.sessions.addMessage({
        sessionId,
        role: "assistant",
        content: full,
        intent: intent.type,
      });
      if (!this.sessions.get(sessionId)?.title || this.sessions.get(sessionId)?.title === "新对话") {
        this.sessions.update(sessionId, { title: content.slice(0, 24) });
      }
      yield { type: "done", sessionId, messageId: saved.id };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      yield { type: "error", message };
    }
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
        return this.sessions
          .list()
          .map((item) => `${item.pinned ? "[置顶] " : ""}${item.id.slice(0, 8)}  ${item.title}`)
          .join("\n") || "还没有会话。";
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

  private clarifyPrompt(content: string, intent: IntentResult): string {
    const slot = intent.missing?.[0] ?? "goal";
    if (slot === "question") return "我在听。请直接描述你的问题，例如「OpenCode 怎么配置模型」。";
    return `你提到了「${content}」，但信息还不够。请补充你想完成的目标，以及期望的输出（文档说明 / 代码 / 排错）。`;
  }

  private async composeAnswer(
    content: string,
    intent: IntentResult,
    _history: Message[],
  ): Promise<string> {
    if (intent.type === "greeting") {
      return "你好，我是 QABot。可以直接问 OpenCode / 知识库问题，也可以说「帮我写一个 React 组件」。左侧可以管理会话。";
    }

    if (intent.type === "codegen" || intent.type === "repair") {
      const generated = this.codegen.generate({ prompt: content });
      const issues = this.codegen.validate(generated.code);
      const extra = issues.length ? `\n\n静态检查：${issues.join("；")}` : "\n\n静态检查：括号配对通过。";
      return `${generated.notes}\n\n\`\`\`${generated.language}\n${generated.code}\`\`\`${extra}`;
    }

    const hits = this.knowledge.search(content);
    if (hits.length > 0) {
      const blocks = hits.map(
        (hit, index) =>
          `### ${index + 1}. ${hit.doc.title}\n${hit.snippet}\n\n来源：\`${hit.doc.id}\``,
      );
      return `我根据知识库检索到以下内容：\n\n${blocks.join("\n\n")}\n\n如需更具体的步骤，可以继续追问某一个来源。`;
    }

    if (intent.type === "knowledge") {
      return "知识库里没有足够匹配的文档。可以把问题写得更具体，或把 Markdown 文档放到 `qabot/knowledge/` 后重试。";
    }

    return "我可以帮你做知识问答、代码生成和简单排错。试试问「QABot 怎么用」或「帮我写一个计数器组件」。";
  }

  private async *streamAnswer(
    full: string,
    history: Message[],
    intent: IntentResult,
  ): AsyncGenerator<string> {
    if (!this.llm.enabled) {
      for await (const chunk of chunkText(full)) {
        yield chunk.text;
      }
      return;
    }

    const system = [
      "你是 QABot，OpenCode 智能问答机器人的 Web 助手。",
      "优先依据用户消息和已给出的本地检索结果回答。",
      "需要代码时使用 Markdown 代码块并标注语言。",
      `当前识别意图：${intent.type}（${intent.reason}）`,
    ].join("\n");

    try {
      for await (const chunk of this.llm.stream(
        history.map((item) => ({ role: item.role, content: item.content })),
        system,
      )) {
        yield chunk.text;
      }
    } catch {
      for await (const chunk of chunkText(full)) {
        yield chunk.text;
      }
    }
  }
}

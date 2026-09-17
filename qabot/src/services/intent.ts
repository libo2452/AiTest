export type IntentType =
  | "greeting"
  | "knowledge"
  | "codegen"
  | "repair"
  | "smalltalk"
  | "clarify"
  | "command";

export interface IntentResult {
  type: IntentType;
  confidence: number;
  reason: string;
  missing?: string[];
}

const RULES: Array<{ type: IntentType; keywords: string[]; reason: string }> = [
  {
    type: "greeting",
    keywords: ["你好", "您好", "hi", "hello", "早上好", "晚上好", "在吗"],
    reason: "命中问候关键词",
  },
  {
    type: "command",
    keywords: ["/list", "/create", "/switch", "/help", "/pin", "/unpin"],
    reason: "斜杠命令",
  },
  {
    type: "repair",
    keywords: ["报错", "修复", "bug", "报错了", "为什么错", "error", "fix", "异常"],
    reason: "命中修复/排错关键词",
  },
  {
    type: "codegen",
    keywords: ["写一个", "生成代码", "帮我写", "实现一个", "react组件", "函数", "代码"],
    reason: "命中代码生成关键词",
  },
  {
    type: "knowledge",
    keywords: ["怎么用", "如何", "配置", "文档", "opencode", "qabot", "知识库", "会话", "热加载"],
    reason: "命中知识问答关键词",
  },
];

/**
 * Rule-based intent classifier from chapter 22.
 * Five primary classes plus slash-command / clarify.
 */
export function classifyIntent(text: string, pendingSlots: string[] = []): IntentResult {
  const raw = text.trim();
  if (!raw) {
    return { type: "clarify", confidence: 0.9, reason: "空输入", missing: ["question"] };
  }

  if (pendingSlots.length > 0 && raw.length < 80) {
    return {
      type: "clarify",
      confidence: 0.7,
      reason: "存在未完成追问槽位",
      missing: pendingSlots,
    };
  }

  const lower = raw.toLowerCase();
  for (const rule of RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
      return { type: rule.type, confidence: 0.82, reason: rule.reason };
    }
  }

  if (raw.length < 6) {
    return {
      type: "clarify",
      confidence: 0.6,
      reason: "问题过短，需要追问",
      missing: ["goal"],
    };
  }

  return { type: "smalltalk", confidence: 0.45, reason: "未命中规则，走闲聊兜底" };
}

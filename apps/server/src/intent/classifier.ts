import type { IntentResult, IntentRule, NormalizedMessage } from "./types.js";
const TRACE_ID = /\b[0-9a-f]{16,32}\b/i;
export const DEFAULT_INTENT_RULES: IntentRule[] = [
 { intent: "prod_incident", confidence: 0.96, patterns: [/生产环境|线上|prod(?:uction)?/i, /报错|异常|故障|定位|排查|500|timeout/i], capabilities: ["trace.query", "log.search", "git.source", "config.query"] },
 { intent: "test_incident", confidence: 0.94, patterns: [/测试环境|test环境|staging|预发/i, /报错|异常|故障|定位|排查|500|timeout/i], capabilities: ["log.search", "config.query", "git.source"] },
 { intent: "deployment_analysis", confidence: 0.88, patterns: [/部署|发布|回滚|deployment|release/i], capabilities: ["deployment.query", "log.search"] },
 { intent: "config_query", confidence: 0.86, patterns: [/配置中心|配置项|配置变更|nacos|apollo/i], capabilities: ["config.query"] },
 { intent: "log_query", confidence: 0.84, patterns: [/查日志|日志|log\s*查询/i], capabilities: ["log.search"] },
 { intent: "code_analysis", confidence: 0.82, patterns: [/代码|源码|调用链|堆栈|stack trace|分析代码/i], capabilities: ["git.source"] }
];
export class IntentClassifier {
 private rules: IntentRule[];
 constructor(rules: IntentRule[] = DEFAULT_INTENT_RULES) { this.rules = rules; }
 setRules(rules: IntentRule[]) { this.rules = rules; }
 classify(message: NormalizedMessage): IntentResult {
  const text = message.text;
  const sourceEnvironment = String(message.metadata.environment ?? "").toLowerCase();
  const environment: "production" | "test" | "staging" | undefined = /prod|production|生产/.test(sourceEnvironment) ? "production" : /test|测试/.test(sourceEnvironment) ? "test" : /stage|预发/.test(sourceEnvironment) ? "staging" : undefined;
  const traceId = text.match(TRACE_ID)?.[0] ?? (typeof message.metadata.traceId === "string" ? message.metadata.traceId : undefined);
  let selected: IntentRule | undefined;
  for (const rule of this.rules) if (rule.patterns.every(pattern => pattern.test(text))) { selected = rule; break; }
  if (!selected && traceId) selected = { intent: environment === "production" ? "prod_incident" : "test_incident", confidence: 0.72, patterns: [], capabilities: environment === "production" ? ["trace.query", "log.search", "git.source", "config.query"] : ["trace.query", "log.search", "git.source"] };
  if (!selected && (message.sourceType === "alert" || message.sourceType === "webhook")) selected = { intent: environment === "production" ? "prod_incident" : "test_incident", confidence: 0.7, patterns: [], capabilities: ["log.search"] };
  const intent = selected?.intent ?? "general_chat";
  const context = { ...(environment ? { environment } : {}), ...(traceId ? { traceId } : {}), ...(typeof message.metadata.service === "string" ? { service: message.metadata.service } : {}) };
  const missingFields = intent === "prod_incident" && !traceId ? ["traceId"] : [];
  return { intent, confidence: selected?.confidence ?? 0.99, source: { channel: message.channel, type: message.sourceType }, context, entities: {}, missingFields, suggestedAgent: intent === "prod_incident" ? "production-incident" : intent === "test_incident" ? "test-incident" : "assistant", requiredCapabilities: selected?.capabilities ?? [] };
 }
}

export const intentClassifier = new IntentClassifier();

# 架构与代码对照

总结篇 29 把 QABot 写成五层：入口、核心、服务、工具、数据。本仓库对应关系如下。

```
浏览器
  └─ qabot/src/web/public/     HTML/CSS/JS
        │  Cookie 无状态，REST + SSE
        ▼
Fastify  qabot/src/web/server.ts
        │
        ▼
QABot    qabot/src/core/qabot.ts
        ├─ SessionManager   qabot/src/data/
        ├─ Intent           qabot/src/services/intent.ts
        ├─ Knowledge        qabot/src/services/knowledge.ts
        ├─ Codegen          qabot/src/services/codegen.ts
        ├─ HotReload        qabot/src/services/hotreload.ts
        └─ LlmClient        qabot/src/services/llm.ts
```

## 数据层（项目篇 20）

三张表：

- `sessions`：会话元数据，支持置顶
- `messages`：一条会话内的用户 / 助手消息
- `memories`：跨轮次记忆槽（预留）

消息正文只存在本地库，供 Web 回放。若后续对接真实 `opencode serve`，可以把 `opencode_session_id` 做成指针，避免两套消息各写一份。

## 服务层（项目篇 21–24）

| 能力 | 文件 | 行为 |
| --- | --- | --- |
| 意图 | `intent.ts` | 规则分类，空输入或过短则追问 |
| 知识库 | `knowledge.ts` | 扫描 `qabot/knowledge/*.md` 做关键词检索 |
| 代码生成 | `codegen.ts` | 无 API Key 时用模板；带静态括号检查 |
| 热加载 | `hotreload.ts` | `fs.watch(plugins/)`，版本写在插件文件里 |
| LLM | `llm.ts` | 有 `GEMINI_API_KEY` 则走 Gemini SSE，否则本地切块 |

## Web 层（项目篇 25）

- 静态页零构建
- `POST /api/chat` 用 `reply.hijack()` 写 SSE，避免 Fastify 缓冲整包
- 前端 `api.js` 解析 `data:` 帧，`app.js` 更新同一条助手气泡

更细的接口见 [api.md](api.md)。

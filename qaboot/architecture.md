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
        ├─ HotReload        qabot/src/services/hotreload.ts
        └─ OpenCodeClient   qabot/src/services/opencode.ts
              │
              ▼
        opencode serve      http://127.0.0.1:4096
              POST /session
              POST /session/:id/prompt_async
              POST /session/:id/message
              GET  /event
              GET  /global/health
```

## 数据层（项目篇 20）

三张表：

- `sessions`：会话元数据，支持置顶
- `messages`：一条会话内的用户 / 助手消息
- `memories`：跨轮次记忆槽（预留）

本地 `sessions.opencode_session_id` 指向 `opencode serve` 上的真实会话。Web 回放读本地消息；模型推理走 OpenCode HTTP。

## 服务层（项目篇 21–24）

| 能力 | 文件 | 行为 |
| --- | --- | --- |
| 意图 | `intent.ts` | 规则分类，空输入或过短则追问 |
| 知识库 | `knowledge.ts` | 扫描 `qabot/knowledge/*.md` 做关键词检索 |
| 热加载 | `hotreload.ts` | `fs.watch(plugins/)`，版本写在插件文件里 |
| OpenCode | `opencode.ts` | 调用 `opencode serve` 的 session / message / SSE，不再走 Gemini |

## Web 层（项目篇 25）

- 静态页零构建
- `POST /api/chat` 用 `reply.hijack()` 写 SSE，避免 Fastify 缓冲整包
- 前端 `api.js` 解析 `data:` 帧，`app.js` 更新同一条助手气泡

更细的接口见 [api.md](api.md)。

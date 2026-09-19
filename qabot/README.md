# QABot Web 可视化交互界面

对应文档：[项目篇25] 构建OpenCode机器人Web可视化交互界面。

完整文档目录：[`../qaboot/`](../qaboot/README.md)。

原文直链被 CSDN WAF 拦截，本目录按该文公开摘要与系列专栏（项目篇 19-24、总结篇 29）还原实现：

- Fastify HTTP 服务 + 静态前端
- SSE 流式回复
- 会话管理（SQLite）
- Markdown 富文本与代码高亮
- 热加载状态协同
- CORS / 常见异常处理

## 启动

```bash
cd qabot
npm install
npm run dev
```

浏览器打开 `http://127.0.0.1:8080`。

未配置 `GEMINI_API_KEY` 时走本地规则 + 知识库检索，界面与 SSE 流程仍可完整体验。

## 目录

```
qabot/
├── src/index.ts                 # 入口：装配数据层 / 服务层 / Web
├── src/core/qabot.ts            # QABot 主流程与斜杠命令
├── src/data/                    # SQLite + SessionManager
├── src/services/                # 意图、知识库、代码生成、热加载、LLM
├── src/web/server.ts            # Fastify + CORS + SSE + 静态资源
└── src/web/public/              # 聊天界面（HTML/CSS/JS）
```

## HTTP API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查、知识库数量、热加载状态 |
| GET/POST/PATCH/DELETE | `/api/sessions` | 会话 CRUD |
| POST | `/api/chat` | SSE 流式对话 |
| GET | `/api/hotreload` | 插件热加载状态 |

SSE 事件：`meta` / `delta` / `done` / `error`。

## 验证

```bash
npm test
npm run lint
```

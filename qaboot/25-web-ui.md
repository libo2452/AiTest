# 项目篇 25：构建 OpenCode 机器人 Web 可视化交互界面

## 目标

前 24 篇已经把 QABot 的后端能力搭起来：会话、知识库、意图识别、代码生成、插件热加载。这些能力原先只在终端里用。

本篇要给机器人加一层浏览器界面，让团队成员不用记命令行也能：

- 用富文本看回复
- 看代码高亮
- 管理多个会话
- 通过 SSE 看流式输出

完成后，QABot 从终端工具变成可分享的 Web 服务。

## 技术选型

| 层 | 选型 | 说明 |
| --- | --- | --- |
| HTTP | Fastify | 静态托管、REST、SSE |
| 前端 | HTML / CSS / JS | 无构建步骤，CDN 引入 marked、highlight.js、DOMPurify |
| 跨域 | `@fastify/cors` | 便于本地或其它端口调试 |
| 流式 | SSE（`POST /api/chat`） | 事件：`meta` / `delta` / `done` / `error` |
| 会话 | SQLite + SessionManager | 与项目篇 20 同一套模型 |
| 热加载 | 监听 `plugins/` | 与项目篇 24 协同，Web 健康检查里露出状态 |

## 功能清单

1. Fastify 启动 HTTP 服务，托管 `public/` 聊天页
2. 左侧会话列表：新建、搜索、置顶、删除
3. 主区消息流：用户气泡、助手 Markdown、代码高亮
4. 输入框发送后走 SSE，打字机效果更新同一条助手消息
5. 斜杠命令：`/help` `/list` `/create` `/switch` `/pin` `/unpin`
6. `/api/health` 返回知识库篇数和热加载状态
7. 端口占用、空内容、会话不存在、SSE 中断等异常返回明确错误

## 建议目录

```
qabot/
├── src/web/server.ts
├── src/web/public/index.html
├── src/web/public/css/app.css
├── src/web/public/js/api.js
├── src/web/public/js/markdown.js
├── src/web/public/js/app.js
├── src/core/qabot.ts
├── src/data/
└── src/services/
```

本仓库已按该结构落地，见 [`../qabot/`](../qabot/)。

## 启动

```bash
cd qabot
npm install
npm run dev
```

默认 `http://127.0.0.1:8080`。问答请求转发到 `opencode serve`（`OPENCODE_BASE_URL`，默认 `http://127.0.0.1:4096`），通过 `POST /session/:id/prompt_async` + `GET /event` 流式取回复，失败时回退 `POST /session/:id/message`。

## 常见异常

| 现象 | 处理 |
| --- | --- |
| 端口被占用 | 改环境变量 `PORT` |
| 跨域失败 | 服务端已开 CORS，确认请求打到 Fastify 而不是其它端口 |
| SSE 没有增量 | 看响应是否为 `text/event-stream`，事件是否为 `data: {...}` |
| 代码不高亮 | marked 15 不再支持 `highlight` 选项，需在渲染后对 `pre code` 调 highlight.js |
| 热加载无变化 | 确认改的是 `plugins/` 下 `.ts/.js`，并刷新 `/api/health` |
| OpenCode 未连接 | 先跑 `opencode serve --port 4096`，或改 `OPENCODE_BASE_URL` |

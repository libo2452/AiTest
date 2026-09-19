# 原文来源

## 主文档

- 标题：[项目篇25] 构建OpenCode机器人Web可视化交互界面
- 作者：逐辉者（CSDN `zsh_1314520`）
- 地址：https://blog.csdn.net/zsh_1314520/article/details/164062449
- 专栏：https://blog.csdn.net/zsh_1314520/category_13181917.html

## 抓取说明

直链在当前环境会被 CSDN WAF 拦截（403 / JS 挑战），无法拿到全文 HTML。

本目录文档依据以下公开信息还原，用自己的话整理，不粘贴原文正文：

- CSDN 博客列表与搜索接口返回的标题、摘要、关键词
- 同系列项目篇 19–24、部署篇 26–28、总结篇 29–30 的公开摘要
- 仓库内已落地的 `qabot/` 实现

## 关键词（项目篇 25）

Fastify、Web 界面、SSE、流式响应、热加载、QABot、OpenCode、前端交互、HTTP API、跨域处理。

## 关联实现

| 文档要点 | 代码位置 |
| --- | --- |
| Fastify HTTP + 静态前端 | `qabot/src/web/server.ts`、`qabot/src/web/public/` |
| SSE 流式对话 | `POST /api/chat` |
| 会话管理 | `qabot/src/data/session-manager.ts` |
| 热加载协同 | `qabot/src/services/hotreload.ts`、`GET /api/hotreload` |
| OpenCode HTTP | `qabot/src/services/opencode.ts`（不再调用 Gemini） |
| 富文本 / 代码高亮 | `qabot/src/web/public/js/markdown.js` |

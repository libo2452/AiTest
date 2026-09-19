# qaboot 文档目录

本目录存放 OpenCode QABot 系列的相关文档，对应 CSDN 专栏《全网最新 OpenCode 入门到精通》。

实现代码在仓库的 [`qabot/`](../qabot/README.md)，不在本目录。

## 文档清单

| 文件 | 说明 |
| --- | --- |
| [00-source.md](00-source.md) | 原文链接、抓取说明、还原依据 |
| [25-web-ui.md](25-web-ui.md) | 项目篇 25：Web 可视化交互界面（本次实现主文档） |
| [series-index.md](series-index.md) | 专栏 01–30 篇目录与摘要 |
| [architecture.md](architecture.md) | 分层架构与代码目录对照 |
| [api.md](api.md) | Web HTTP / SSE 接口说明 |

## 快速入口

- 要跑界面：进入 `qabot/`，执行 `npm install && npm run dev`，打开 `http://127.0.0.1:8080`
- 要对照文档改代码：先读 `25-web-ui.md`，再看 `architecture.md`

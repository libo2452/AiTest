# OpenCode 快速上手

OpenCode 是终端里的 AI 编程助手，也可以通过 `opencode serve` 对外提供 HTTP + SSE 接口。

## 常用命令

- `opencode` 启动 TUI
- `opencode serve --hostname 127.0.0.1 --port 4096` 启动无界面服务
- `/init` 生成项目级 `AGENTS.md`
- `/sessions` 查看和切换会话
- `/compact` 压缩过长上下文

## 配置

全局配置一般在 `~/.config/opencode/opencode.json`。可以同时配置多个模型提供商，并在 TUI 里用 `/models` 切换。

# Aether Agent · MVP-012

TypeScript + Hono + React + SQLite + ChromaDB modular AI Agent.

## WeChat ClawBot channel

The Channels page supports direct WeChat ClawBot binding through Tencent's iLink protocol. Configure `CHANNEL_CREDENTIALS_KEY` in the root `.env` (at least 24 characters) before scanning the QR code. Bot credentials are encrypted with AES-256-GCM in SQLite. Incoming private text messages and voice transcripts are routed into isolated `wechat-clawbot` sessions and handled by the same Aether chat runtime; text replies are sent back with the inbound context token. The current integration is text-first; image/video/file transfer and multimodal processing are not included yet. See [Tencent openclaw-weixin protocol](https://github.com/Tencent/openclaw-weixin/blob/main/docs/protocol.md) for the upstream protocol.

## MCP servers
Copy config/mcp/servers.example.yaml to config/mcp/servers.yaml. Configure URLs and environment-variable-backed credentials. Aether supports Streamable HTTP and stdio, startup connection, reconnect, discovery, capability routing and redacted SQLite audits. Production tool calls are deny-by-default unless a tool is listed in productionReadOnlyTools.

## Long-term memory

Long-term memory is user-scoped. SQLite is the source of truth; ChromaDB is an optional semantic index behind the replaceable VectorStore interface. The Memory page supports listing, filtering, creating, editing and deleting memories. If embeddings or ChromaDB are unavailable, writes remain durable in SQLite and search falls back to keyword matching. In chat, explicitly start a message with "记住" (for example, "记住：我使用 Java 21 开发 Aether") to save that fact and associate it with the current conversation. Ordinary messages are not automatically promoted to long-term memory.

Configure `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY` and `EMBEDDING_MODEL` for semantic indexing and retrieval. Without them, SQLite persistence and keyword search remain available.

## Skills
Project-level Skills live under skills/ as directories with SKILL.md. Use GET /api/skills to list, GET /api/skills/:id to read, POST /api/skills to create, and PUT /api/skills/:id to update. GET /api/skills/export/codex returns a Codex project Skill file map.

**Log access policy:** log retrieval is Skill-gated. The `logging/log-analysis` Skill declares `log.search` and `log.record` capabilities in its frontmatter. The workflow engine grants those capabilities only after successfully loading that Skill; the MCP plugin bridge rejects direct log-tool calls without the grant. Ordinary Agent tools do not receive log MCP tools.

## Real log platform MCP
Aether connects to a real log platform through its remote Streamable HTTP MCP endpoint. The remote MCP server must expose read-only search/record tools; map their actual tool names to `log.search` and `log.record` in `config/mcp/servers.yaml`. The sample `remote-logs` entry is disabled until you supply the endpoint, bearer-token environment variable and tool names. This is intentionally vendor-neutral because Elasticsearch, Loki, SLS and Splunk deployments may use different MCP servers and tool schemas. The included demo server is synthetic and is only for local integration tests.

## Codex Agent channel

Agent Profiles support `channel.type: model` (default) and `channel.type: codex`. A Codex profile executes the Workflow Agent node through the Codex CLI instead of the configured model provider. No API key is stored in Aether: install Codex CLI on the Aether host and authenticate it as the same operating-system user that runs the Aether server.

Check the connection in the Agent management page or call `GET /api/agents/codex/status`. On the Aether host, run `codex login` and complete the ChatGPT sign-in, then verify with `codex login status`. Set `CODEX_CLI_PATH` only if the executable is not on PATH. A Docker deployment must provide the CLI and its authenticated Codex home/credential store to the container user; never commit or expose `~/.codex/auth.json`.

Codex runs with `--sandbox read-only`. Aether stages only the Agent's configured Skills and exposes only MCP tools whose capabilities were granted by those Skills and allowed by the Agent profile. In production, the tool must additionally appear in that MCP server's `productionReadOnlyTools` list. This is still a local Codex CLI integration: use a trusted, private Aether host, protect the Agent API, and use read-only credentials on remote MCP servers.

## Codex CLI standalone endpoint

POST `/api/agents/codex/execute` runs a read-only Codex CLI task, stages selected Skills under `.agents/skills`, and writes a temporary MCP config. This endpoint is retained for direct testing; Agent Profile routing should be preferred for normal conversations.

## Local development
Node.js 24+, pnpm 10+, Docker for ChromaDB.
```bash
cp .env.example .env
pnpm install
docker compose up -d chroma
pnpm dev
```
Verification: `pnpm typecheck && pnpm test && pnpm build`

## End-to-end MCP demo

The example MCP config enables a local stdio log server. From the repository root:
```bash
cp config/mcp/servers.example.yaml config/mcp/servers.yaml
pnpm install
pnpm dev
```
The server starts the demo MCP process on demand, discovers `search_logs` and `get_log_record`, maps them to `log.search` / `log.record`, and makes them available to incident workflows. Try a chat request mentioning the demo trace ID `7f3a9c2d1e4b5a6f`. The stdio integration test starts the same MCP server, discovers both tools, verifies direct log calls are rejected without Skill authorization, then invokes `log.search` with the Skill capability grant and checks the SQLite audit record.

## Agent profiles and service context

Agent profiles live in `config/agents/profiles.yaml`. Each profile binds intents to a workflow, execution mode, required context, recommended Skills, capabilities, channel, and an operating policy. The runtime loads this file before routing chat messages. Service metadata lives in `config/context/services.yaml`.

The Context Builder adds the selected profile, incident source/environment, trace ID, service metadata, MCP routing hints, and safety flags to the workflow Agent context. Copy `config/mcp/bindings.example.yaml` to `config/mcp/bindings.yaml` and map each service observability provider ID to an MCP server ID and capabilities. Bindings do not grant tool permissions; Skill grants and MCP production allowlists remain mandatory. Production contexts are read-only and automatic changes are disabled.

## Service registry management

Open **服务注册** in the web console to create, edit, and delete service metadata. The API is available under `/api/services`. Service definitions are persisted in SQLite; `config/context/services.yaml` remains the seed source.

### Agent 独立模型配置

在「Agent 管理」中可选择系统默认模型或独立 OpenAI-compatible 模型。API Key 只填写服务端环境变量名，不填写密钥值。


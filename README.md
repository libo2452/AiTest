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

## Codex
Install Codex CLI on the Aether host and set CODEX_CLI_PATH if it is not on PATH. POST /api/agents/codex/execute runs a read-only Codex CLI task, stages selected Skills under .agents/skills, and creates temporary .codex/config.toml MCP entries. Only MCP tools in productionReadOnlyTools are exposed to Codex. The temporary workspace is removed after execution.

Export a portable Codex Agent Plugin with GET /api/plugins/codex/export.zip. The archive includes plugin.json, mcp.json, Skills and a local marketplace entry. It never contains credentials; configure authentication after installation. The portable plugin is a distribution bundle and does not enforce Aether's runtime production policy, so use read-only server credentials and host-side tool restrictions.

## Local development
Node.js 24+, pnpm 10+, Docker for ChromaDB.
```bash
cp .env.example .env
pnpm install
docker compose up -d chroma
pnpm dev
```
Verification: pnpm typecheck && pnpm test && pnpm build

## End-to-end MCP demo

The example MCP config enables a local stdio log server. From the repository root:
```bash
cp config/mcp/servers.example.yaml config/mcp/servers.yaml
pnpm install
pnpm dev
```
The server starts the demo MCP process on demand, discovers `search_logs` and `get_log_record`, maps them to `log.search` / `log.record`, and makes them available to incident workflows. Try a chat request mentioning the demo trace ID `7f3a9c2d1e4b5a6f`. The stdio integration test starts the same MCP server, discovers both tools, verifies direct log calls are rejected without Skill authorization, then invokes `log.search` with the Skill capability grant and checks the SQLite audit record.


## Agent profiles and service context

Agent profiles live in `config/agents/profiles.yaml`. Each profile binds intents to a workflow, execution mode, required context, recommended Skills, capabilities, and an operating policy. The runtime loads this file before routing chat messages.

Service metadata lives in `config/context/services.yaml`. Register service IDs, aliases, supported environments, runtime/framework versions, repository metadata, dependencies, observability backends, and SLO targets. Do not put credentials or tokens in this file; use environment variables or a secret manager.

The Context Builder adds the selected profile, incident source/environment, trace ID, service metadata, MCP routing hints, and safety flags to the workflow Agent context. Copy `config/mcp/bindings.example.yaml` to `config/mcp/bindings.yaml` and map each service observability provider ID (for example `loki`, `prometheus`, `tempo`) to an MCP server ID and capabilities. The binding registry supports environment-scoped routes, so the same provider (for example Loki) can point to a production MCP server and a test MCP server. At runtime Aether connects only the server selected for the service and environment, registers its discovered tools, and resolves duplicate capabilities against the selected server. If the configured server is unavailable, Aether fails that capability rather than falling back to another environment. Bindings do not grant tool permissions; Skill grants and MCP production allowlists remain mandatory. Production contexts are marked read-only and automatic changes are always disabled. Plugin execution remains separately gated by capabilities granted from loaded Skills; the profile capability list is descriptive and does not grant tool access.

The sample service registry is intentionally empty. Add your actual services before expecting service-specific repository, dependency, or observability context to appear.


## Service registry management

Open **服务注册** in the web console to create, edit, and delete service metadata. The API is available under `/api/services` (GET/POST, `/api/services/:id` GET/PUT/DELETE). Service definitions are persisted in SQLite; `config/context/services.yaml` remains the seed source for services maintained as code. Database overrides take precedence, and deleted seed entries are tombstoned so they do not reappear on restart.

The registry describes service identity, environments, runtime, repository, dependencies, observability provider identifiers, and SLO targets. It does not store credentials, create MCP connections, or grant tool capabilities. Actual access still requires configured MCP servers, Skill capability grants, and server-side production read-only enforcement.


### Agent 独立模型配置

在「Agent 管理」中可以为单个 Agent 配置独立的 OpenAI-compatible Base URL、模型名称和 API Key 环境变量名。三个字段全部填写时，该 Agent 的 Workflow Agent 节点使用独立模型；全部留空时继承「系统设置」中的默认模型。请勿把 API Key 填入 Agent Profile：只填写环境变量名，并在 Aether Server 的运行环境（.env 或容器 Secret）中设置对应密钥。例如：

```dotenv
AETHER_INCIDENT_API_KEY=replace-with-your-secret
```

```yaml
profiles:
  - id: production-incident
    name: Production Incident Analyst
    intents: [prod_incident]
    workflowId: production-incident-workflow
    mode: read_only
    requiredContext: [traceId]
    skillIds: [logging/log-analysis, incident/production-incident]
    allowedCapabilities: [log.search]
    model:
      baseUrl: https://your-openai-compatible-host/v1
      model: your-reasoning-model
      apiKeyEnv: AETHER_INCIDENT_API_KEY
```

密钥只从服务端环境读取；Agent API 仅返回密钥环境变量是否已配置，不返回密钥值。修改 .env / 容器 Secret 后需重启服务。独立模型配置目前用于该 Agent 的 Workflow Agent 节点；普通聊天及未设置独立模型的 Agent 仍使用系统默认模型。

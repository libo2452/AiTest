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

ChromaDB supports two modes, switched by `CHROMA_IS_PERSISTENT` in the root `.env`:

- **Persistent mode (default):** `CHROMA_IS_PERSISTENT=TRUE`. Chroma writes its database under `CHROMA_DATA_PATH` (default `./data/chroma`), so vectors survive restarts and container replacement.
- **Memory mode:** `CHROMA_IS_PERSISTENT=FALSE`. Chroma keeps vectors in process memory only; all vector data is cleared when the Chroma process/container restarts. The data directory mount remains harmlessly available but is not used for persistence.

The Chroma service runs on the same machine. The server container reaches it over the private Compose network; local development tools can reach it at `http://localhost:8000`. The port is bound to loopback only and is not exposed to the LAN. No Chroma Cloud account or remote vector database is required. In persistent mode, back up `data/chroma/` together with `data/aether.db`; do not commit either directory.

```bash
cp .env.example .env
pnpm install
mkdir -p data/chroma
# Choose TRUE (persistent) or FALSE (memory) in .env:
# CHROMA_IS_PERSISTENT=TRUE
docker compose up -d chroma
pnpm dev
```
To switch modes, change `CHROMA_IS_PERSISTENT` in `.env` and recreate Chroma with `docker compose up -d --force-recreate chroma`. Switching to memory mode does not delete the files already on disk; switching back to persistent mode makes the prior persistent index available again.

For a full container deployment use `docker compose up -d`; the API runs from the official Node.js image and installs/builds the app at container startup, while the Web service runs the official nginx image. The same host directory is mounted into Chroma so persistent-mode data survives container replacement.

If you previously used the named Docker volume `chroma_data`, back it up or copy its contents into `./data/chroma` before switching to this bind-mounted directory, otherwise the old vector index will not appear in the new location.

Verification: `pnpm typecheck && pnpm test && pnpm build`

## Legacy Microsoft Office files

The knowledge-base importer and message attachments also accept legacy `.doc`, `.xls` and `.ppt` files through an optional LibreOffice conversion step. Install LibreOffice on the Aether server host/container and ensure `soffice` is on PATH. If the executable is elsewhere, set `LIBREOFFICE_PATH=/absolute/path/to/soffice`. When LibreOffice is absent, modern formats and other supported files continue to work; importing a legacy file returns an explicit installation hint. Legacy files are converted in an isolated temporary directory to plain text and the temporary files are removed after conversion. Text extraction does not preserve complex layout, charts, or all spreadsheet structure. The conversion process is time-limited; scanned PDFs are not covered by this feature.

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

### 模型管理

模型服务通过控制台「模型管理」页面维护，模型定义与密钥不再放在配置文件中。可配置多个 OpenAI-compatible 服务商模型，设置默认模型并执行连通性测试。Agent Profile 只保存 modelId 引用；对话可在输入框旁选择本次使用的模型。API Key 使用 SESSION_SECRET 派生密钥通过 AES-256-GCM 加密后保存在 SQLite，生产环境必须妥善备份 SESSION_SECRET。


## 意图识别配置

控制台「意图识别」页面维护分类规则。规则按页面顺序匹配；同一规则内的多个正则 patterns 是 AND 关系。规则保存到 SQLite 的 app_settings，重启后保留。规则 intent 必须与 Agent Profile 的 intents 完全一致才能路由到该 Agent。未匹配消息进入 general_chat。capabilities 是分类结果中的需求提示，不会直接授予工具权限。

## 自定义 Agent 配置步骤

1. 在 Skills 管理中导入 Skill 目录 ZIP；SKILL.md frontmatter 必须有 name、description，可用 capabilities 声明工具能力。
2. 在「意图识别」新增规则，配置 intent 标识、正则表达式、能力提示并启用。
3. 在「Agent 管理」新增 Profile，intents 填写规则中的同名 intent。
4. Workflow ID 必须对应 apps/server/src/workflows/definitions/ 中已有的 YAML Workflow；管理页面不会自动创建 Workflow。
5. 绑定 Skill IDs，并将 allowedCapabilities 限制为已绑定 Skill 实际声明能力的子集。
6. 生产环境选择 read_only，设置 requiredContext（通常至少 traceId）、System Prompt、环境策略。
7. 选择 model 或 codex 通道；独立模型只填写服务端 API Key 环境变量名，Codex 使用运行 Aether 的系统用户登录状态。
8. 用意图识别页面的规则测试验证分类，再从对话中心验证实际 Agent 路由。

生产安全边界不能只依赖 Prompt：生产 MCP 工具还必须通过 Skill grants、Agent capability ceiling、productionReadOnlyTools allowlist，并使用只读凭据。


### Workflow 可视化管理

控制台「Workflow 管理」支持查看、创建、编辑、复制和删除 Workflow；可通过表单维护触发意图、运行环境、输出格式以及 Plugin / Skill / Agent 节点，支持节点上下移动调整执行顺序。YAML 模式支持查看、编辑和服务端校验。Workflow 定义覆盖保存在 SQLite 的 `app_settings`（`workflow.overrides`），内置 YAML 定义继续作为初始模板；删除内置流程会记录 tombstone，避免重启后重新出现。保存后运行时共享 WorkflowRegistry，会在后续请求中使用更新后的定义。当前表单管理节点顺序和参数，不提供并行分支或条件分支画布；Workflow 也不会自行授予 capability，执行仍由 Skill grants、Agent capability ceiling 与 MCP 环境 allowlist 控制。

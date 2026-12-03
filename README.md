# Aether Agent · MVP-012

TypeScript + Hono + React + SQLite + ChromaDB modular AI Agent.

## MCP servers
Copy config/mcp/servers.example.yaml to config/mcp/servers.yaml. Configure URLs and environment-variable-backed credentials. Aether supports Streamable HTTP and stdio, startup connection, reconnect, discovery, capability routing and redacted SQLite audits. Production tool calls are deny-by-default unless a tool is listed in productionReadOnlyTools.

## Skills
Project-level Skills live under skills/ as directories with SKILL.md. Use GET /api/skills to list, GET /api/skills/:id to read, POST /api/skills to create, and PUT /api/skills/:id to update. GET /api/skills/export/codex returns a Codex project Skill file map.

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
The server starts the demo MCP process on demand, discovers `search_logs` and `get_log_record`, maps them to `log.search` / `log.record`, and makes them available to incident workflows. Try a chat request mentioning the demo trace ID `7f3a9c2d1e4b5a6f`. The demo records are synthetic and are not connected to a real log platform.

The stdio integration test starts the same MCP server, discovers both tools, invokes `log.search` through the PluginRegistry bridge, and verifies the SQLite audit record.

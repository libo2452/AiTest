# Aether Agent · MVP-011

TypeScript + Hono + React + SQLite + ChromaDB modular AI Agent.

## Local
Requirements: Node.js 24+, pnpm 10+, Docker for ChromaDB.
```bash
cp .env.example .env
pnpm install
docker compose up -d chroma
pnpm dev
```
Web http://localhost:5173 · API http://localhost:8787/api/health.

## MCP servers
Copy `config/mcp/servers.example.yaml` to `config/mcp/servers.yaml`, enable the servers you intend to use, and supply referenced credentials through environment variables. The real config file is ignored by Git. Aether supports Streamable HTTP and stdio MCP transports, startup connection, manual connect/reconnect/disconnect, tool discovery and capability routing.

API:
- `GET /api/mcp/servers` – configured servers and connection status (never returns header or environment secrets).
- `POST /api/mcp/servers/:id/connect`, `POST /api/mcp/servers/:id/reconnect`, `DELETE /api/mcp/servers/:id`.
- `GET /api/mcp/servers/:id/tools` – discovered tools.
- `POST /api/mcp/capabilities/:capability/call` – invoke a discovered capability.
- `GET /api/mcp/audit` – redacted invocation audit history.

Production is deny-by-default: a tool must be explicitly named in that server's `productionReadOnlyTools` list. Do not put credentials in YAML committed to Git, Skill files, prompts or exported Skill bundles. MCP audit arguments are redacted for common secret field names.

## Skills
Skills live in the repository-level `skills/` tree. Each Skill is a directory containing a `SKILL.md` with YAML frontmatter (`name` and `description`). API endpoints support listing, reading, creating and updating Skills. `GET /api/skills/export/codex` returns a file map under `.agents/skills/` for use by Codex. Review Skills like code before enabling them.

## Verification
`pnpm typecheck && pnpm test && pnpm build`

# Aether Agent

A modular, multi-channel AI Agent platform built with TypeScript and Node.js.

## Requirements

- Node.js 24+
- pnpm 10+

## Start

```bash
pnpm install
cp .env.example .env
pnpm dev
```

- Web console: http://localhost:5173
- API: http://localhost:8787/api/health

Configure an OpenAI-compatible model with `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL`.

## Milestones

- MVP-001/002: TypeScript monorepo, Agent Runtime, model provider and calculator tool.
- MVP-003: SQLite persistence for sessions, messages, runs and events.
- MVP-004: Web chat and operational views.
- MVP-005: OAuth login and user isolation foundation.
- MVP-006: ChromaDB vector adapter and embedding provider.
- MVP-007: Long-term memory APIs and UI.
- MVP-008: Knowledge base ingestion, retrieval and RAG.
- MVP-009: Extensible webhook channel adapter.
- MVP-010: Docker deployment, CI and operational documentation.

## Persistence and API

SQLite uses Node 24's built-in `node:sqlite`; data defaults to `data/aether.db` (ignored by Git). Repository access is isolated under `apps/server/src/storage` so a different SQL backend can be introduced without coupling routes to SQL.

- `POST /api/sessions` create a conversation
- `GET /api/sessions` list conversations
- `GET /api/sessions/:id/messages` list messages and runs
- `POST /api/chat` send a message; optionally pass `sessionId`
- `GET /api/events` inspect recent execution events

## Security

OAuth configuration is optional for local development. Do not expose this server publicly until OAuth, HTTPS, a strong `SESSION_SECRET`, and production access controls are configured. The initial local mode is intentionally single-workspace; per-user authorization is a production prerequisite.

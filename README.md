# Aether Agent

A modular personal AI Agent platform: TypeScript, Hono, React, SQLite and ChromaDB.

## Quick start

Requirements: Node.js 24+, pnpm 10+, Docker (for ChromaDB).

```bash
cp .env.example .env
pnpm install
docker compose up -d chroma
pnpm dev
```

Web: http://localhost:5173 · API: http://localhost:8787/api/health

Configure your OpenAI-compatible chat endpoint using `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`. Configure embeddings separately with `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL`.

## MVP status

- MVP-001/002: TypeScript monorepo, Agent Runtime, model provider and calculator.
- MVP-003: SQLite sessions, messages, runs and event persistence.
- MVP-004: Web chat and session/message/health views.
- MVP-005: GitHub OAuth login and signed HttpOnly session cookie (single workspace; authorization scoping is not yet enforced across every endpoint).
- MVP-006: replaceable VectorStore interface and ChromaDB adapter.
- MVP-007: durable long-term memory CRUD and semantic search.
- MVP-008: text knowledge ingestion, chunking, embedding, vector search and deletion.
- MVP-009: generic authenticated webhook channel adapter.
- MVP-010: Docker Compose, CI and deployment guidance.

## API

- `POST /api/chat` body: `{ "message": "...", "agentId": "assistant", "sessionId": "optional" }`
- `GET/POST /api/sessions`
- `GET /api/sessions/:id/messages`
- `GET /api/events?sessionId=...`
- `GET /api/auth/me`, `GET /api/auth/github`, `POST /api/auth/logout`
- `GET/POST/DELETE /api/memories`, `POST /api/memories/search`
- `GET/POST/DELETE /api/knowledge/documents`, `POST /api/knowledge/search`
- `POST /api/channels/webhook/:token` with `{ "text": "...", "userId": "...", "chatId": "..." }`

## Storage adapters

SQL access is isolated in `storage`; the current implementation uses Node 24's built-in `node:sqlite`. Vector operations depend on `VectorStore`; ChromaDB is the first implementation. Both are replaceable behind these boundaries.

## OAuth setup

Create a GitHub OAuth App and set the callback URL to `http://localhost:8787/api/auth/github/callback`. Configure `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`, `SESSION_SECRET`, and `WEB_URL`. Use HTTPS in production. OAuth is optional for local development.

## Deployment and security

`docker compose up -d` starts the API, web app, and ChromaDB. Persist `./data` and Chroma's volume. Set all secrets through the deployment environment. Do not expose the initial release directly to the public internet: it is a single-workspace MVP and does not yet apply ownership checks to all records. Add a reverse proxy with TLS and enforce per-user authorization before multi-user production use.

## Tests

`pnpm typecheck && pnpm test && pnpm build`

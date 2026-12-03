# Aether Agent · MVP-010

TypeScript + Hono + React + SQLite + ChromaDB modular AI Agent.

## Local
Requirements: Node.js 24+, pnpm 10+, Docker for ChromaDB.
```bash
cp .env.example .env
pnpm install
docker compose up -d chroma
pnpm dev
```
Web http://localhost:5173 · API http://localhost:8787/api/health. Configure AI_BASE_URL, AI_API_KEY, AI_MODEL and separate EMBEDDING_BASE_URL, EMBEDDING_API_KEY, EMBEDDING_MODEL.

## Production
```bash
cp .env.example .env
# Set credentials, a long SESSION_SECRET, OAuth callback and WEBHOOK_TOKEN.
docker compose up -d --build
```
Open http://localhost:8080. SQLite data persists in ./data; Chroma data persists in docker volume chroma_data. Back up both.

## Milestones
- MVP-001/002: TypeScript monorepo, model provider, Agent Runtime and calculator.
- MVP-003: SQLite sessions, messages, runs and events.
- MVP-004: Interactive React chat, session, memory and knowledge console.
- MVP-005: GitHub OAuth, signed HttpOnly cookie and optional auth gate; session ownership isolation.
- MVP-006: replaceable VectorStore and ChromaDB adapter.
- MVP-007: user-scoped long-term memory and semantic search.
- MVP-008: text knowledge ingestion, chunking, embedding, search and deletion.
- MVP-009: authenticated generic webhook channel.
- MVP-010: Docker Compose, Nginx reverse proxy and GitHub Actions CI.

OAuth: create a GitHub OAuth App with callback http://localhost:8787/api/auth/github/callback. Set GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, GITHUB_CALLBACK_URL, SESSION_SECRET, WEB_URL. Enable REQUIRE_AUTH=true in production and use HTTPS.

Security note: MVP, not hardened public multi-tenant software. Apply ownership checks to all future resources, restrict Chroma network access, protect webhook token, use TLS and back up persistent volumes. Knowledge import currently accepts text, not PDF/DOCX; automatic memory extraction and richer channel integrations are future work.

Verification: pnpm typecheck && pnpm test && pnpm build

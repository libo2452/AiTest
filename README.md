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

### Multiple chat models

The legacy AI_BASE_URL / AI_API_KEY / AI_MODEL settings remain supported. To configure multiple OpenAI-compatible chat models, define AI_MODELS_JSON in the repository-root .env. Each profile references an environment variable for its secret; never put API keys directly in the JSON:

```dotenv
AI_MODELS_JSON=[{"id":"provider-a","name":"Provider A","baseUrl":"https://api.example.com/v1","apiKeyEnv":"PROVIDER_A_API_KEY","model":"chat-model-a"},{"id":"provider-b","name":"Provider B","baseUrl":"https://other.example.com/v1","apiKeyEnv":"PROVIDER_B_API_KEY","model":"chat-model-b"}]
PROVIDER_A_API_KEY=replace-me
PROVIDER_B_API_KEY=replace-me
AI_DEFAULT_MODEL=provider-a
```

Restart the server after editing .env. In Settings, select a configured model, test it, then set it as the default. The selected default is stored in SQLite; API keys remain in environment variables.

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
\n\n### MVP-013：多步骤任务规划与执行\n- `POST /api/tasks` 根据目标生成 2–8 个步骤并持久化\n- `POST /api/tasks/:id/execute` 按序执行未完成步骤\n- `POST /api/tasks/:id/retry` 从失败步骤继续\n- `GET /api/tasks`、`GET /api/tasks/:id` 查看任务和步骤状态\n- 管理台新增任务规划页面，查看计划、执行结果和失败原因\n
 
### MVP-014：任务执行控制与人工确认
- 任务支持暂停（在当前步骤结束后生效）、恢复和取消
- 规划器对高影响/不可逆步骤标记 requiresApproval
- 审批步骤未批准前不会执行；用户可批准或拒绝
- 审批决定写入 events 表，任务及步骤状态保存在 SQLite
- API：POST /api/tasks/:id/pause、/cancel、/steps/:stepId/approval

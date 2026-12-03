# Aether Agent

A modular, multi-channel AI Agent platform built with TypeScript and Node.js.

## Stack

- Node.js 24 + TypeScript + pnpm workspaces
- Hono API server
- React + Vite management console
- SQLite for durable application data (next milestone)
- ChromaDB behind a VectorStore adapter (later milestone)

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
- API health: http://localhost:8787/api/health

## Development milestones

1. MVP-001: TypeScript monorepo and web/API foundation.
2. MVP-002: Agent Runtime, model provider and tools.
3. MVP-003: SQLite repositories and durable messages/events.
4. MVP-004: Web chat and observability pages.
5. MVP-005: OAuth/OIDC authentication and user isolation.
6. MVP-006: ChromaDB VectorStore and embedding provider.
7. MVP-007: Long-term memory and visual memory management.
8. MVP-008: Knowledge bases, document ingestion and RAG.
9. MVP-009: Extensible message channels (Web, Feishu, etc.).

The previous Java implementation has been removed from this branch; the TypeScript codebase is the active implementation.

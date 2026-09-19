import path from "node:path";
import Fastify from "fastify";
import cors from "@fastify/cors";
import staticFiles from "@fastify/static";
import type { QABot } from "../core/qabot.ts";
import type { HotReloadManager } from "../services/hotreload.ts";
import type { KnowledgeBase } from "../services/knowledge.ts";
import type { AppConfig } from "../config.ts";

interface ChatBody {
  sessionId?: string;
  content?: string;
}

interface SessionBody {
  title?: string;
  pinned?: boolean;
}

function sendSse(reply: { raw: NodeJS.WritableStream }, payload: unknown): void {
  reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
}

/**
 * Fastify HTTP + SSE + static SPA from chapter 25.
 */
export async function buildServer(
  bot: QABot,
  hotreload: HotReloadManager,
  knowledge: KnowledgeBase,
  cfg: AppConfig,
) {
  const app = Fastify({ logger: true });

  await app.register(cors, {
    origin: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  });

  await app.register(staticFiles, {
    root: cfg.publicDir,
    prefix: "/",
  });

  app.get("/api/health", async () => ({
    ok: true,
    service: "qabot-web",
    time: new Date().toISOString(),
    knowledgeDocs: knowledge.list().length,
    hotreload: hotreload.status(),
    opencode: {
      baseUrl: cfg.opencode.baseUrl,
      ...(await bot.opencodeHealth()),
    },
  }));

  app.get("/api/hotreload", async () => hotreload.status());

  app.post("/api/knowledge/reload", async () => ({
    ok: true,
    count: knowledge.reload(),
  }));

  app.get("/api/sessions", async () => ({ sessions: bot.listSessions() }));

  app.post("/api/sessions", async (request) => {
    const body = (request.body ?? {}) as SessionBody;
    return { session: bot.createSession(body.title) };
  });

  app.get("/api/sessions/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const detail = bot.getSession(id);
    if (!detail) {
      reply.code(404);
      return { error: "session not found" };
    }
    return detail;
  });

  app.patch("/api/sessions/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as SessionBody;
    const session = bot.updateSession(id, body);
    if (!session) {
      reply.code(404);
      return { error: "session not found" };
    }
    return { session };
  });

  app.delete("/api/sessions/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!bot.deleteSession(id)) {
      reply.code(404);
      return { error: "session not found" };
    }
    return { ok: true };
  });

  // SSE streaming chat. POST keeps the message body out of query strings.
  app.post("/api/chat", async (request, reply) => {
    const body = (request.body ?? {}) as ChatBody;
    const content = (body.content ?? "").trim();
    if (!content) {
      reply.code(400);
      return { error: "content is required" };
    }

    let sessionId = body.sessionId;
    if (!sessionId || !bot.getSession(sessionId)) {
      sessionId = bot.createSession(content.slice(0, 24)).id;
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "Access-Control-Allow-Origin": "*",
    });

    try {
      for await (const event of bot.answer(sessionId, content)) {
        sendSse(reply, event);
      }
    } catch (error) {
      sendSse(reply, {
        type: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      reply.raw.end();
    }
  });

  // SPA fallback for refresh on non-API routes.
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith("/api/")) {
      reply.code(404).send({ error: "not found" });
      return;
    }
    reply.sendFile("index.html", path.resolve(cfg.publicDir));
  });

  return app;
}

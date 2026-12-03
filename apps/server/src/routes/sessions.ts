import { Hono } from "hono";
import { z } from "zod";
import { messages, runs, sessions } from "../storage/repositories.js";
export const sessionRoutes = new Hono();
sessionRoutes.get("/sessions", (c) => c.json({ sessions: sessions.list() }));
sessionRoutes.post("/sessions", async (c) => {
  const parsed = z.object({ agentId: z.string().default("assistant"), title: z.string().max(120).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
  return c.json({ session: sessions.create(parsed.data) }, 201);
});
sessionRoutes.get("/sessions/:id/messages", (c) => {
  const session = sessions.get(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  return c.json({ messages: messages.list(c.req.param("id")), runs: runs.list(c.req.param("id")) });
});

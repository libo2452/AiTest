import { Hono } from "hono";
import { z } from "zod";
import { db, id, now } from "../storage/database.js";
import { currentUserId } from "../middleware/auth.js";
import { OpenAIEmbeddingProvider } from "../providers/embeddings.js";
import { ChromaVectorStore } from "../vector/chroma-store.js";

const embed = new OpenAIEmbeddingProvider(
  process.env.EMBEDDING_BASE_URL ?? "",
  process.env.EMBEDDING_API_KEY ?? "",
  process.env.EMBEDDING_MODEL ?? "",
);
const vector = new ChromaVectorStore(
  process.env.CHROMA_URL ?? "http://localhost:8000",
  process.env.CHROMA_COLLECTION ?? "aether",
);
export const memoryRoutes = new Hono();

const inputSchema = z.object({
  content: z.string().trim().min(1).max(8000),
  category: z.string().trim().min(1).max(64).default("general"),
});

async function indexMemory(memory: { id: string; userId: string; content: string; category: string }) {
  const [embedding] = await embed.embed([memory.content]);
  await vector.upsert("memory", [{
    id: memory.id,
    vector: embedding,
    document: memory.content,
    metadata: { userId: memory.userId, category: memory.category },
  }]);
}

export async function createMemory(input: {
  userId: string; content: string; category?: string; sourceSessionId?: string;
}) {
  const memoryId = id();
  const timestamp = now();
  const category = input.category ?? "general";
  db.prepare(`INSERT INTO memories(id,user_id,content,category,source_session_id,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?)`).run(memoryId, input.userId, input.content, category, input.sourceSessionId ?? null, timestamp, timestamp);
  let indexed = false;
  let warning: string | undefined;
  try {
    await indexMemory({ id: memoryId, userId: input.userId, content: input.content, category });
    indexed = true;
  } catch (error) {
    warning = error instanceof Error ? error.message : "Vector index unavailable";
  }
  return { id: memoryId, content: input.content, category, created_at: timestamp, updated_at: timestamp, indexed, ...(warning ? { warning } : {}) };
}

memoryRoutes.get("/memories", c => {
  const uid = currentUserId(c);
  const q = (c.req.query("q") ?? "").trim();
  const category = (c.req.query("category") ?? "").trim();
  const limit = Math.min(200, Math.max(1, Number(c.req.query("limit") ?? 100) || 100));
  const rows = db.prepare(`SELECT m.*, s.title AS source_session_title
    FROM memories m LEFT JOIN sessions s ON s.id=m.source_session_id
    WHERE m.user_id=? AND (?='' OR m.content LIKE '%'||?||'%')
      AND (?='' OR m.category=?)
    ORDER BY m.updated_at DESC LIMIT ?`).all(uid, q, q, category, category, limit);
  return c.json({ memories: rows, total: rows.length });
});

memoryRoutes.get("/memories/:id", c => {
  const row = db.prepare(`SELECT m.*, s.title AS source_session_title
    FROM memories m LEFT JOIN sessions s ON s.id=m.source_session_id
    WHERE m.id=? AND m.user_id=?`).get(c.req.param("id"), currentUserId(c));
  if (!row) return c.json({ error: "Memory not found" }, 404);
  return c.json({ memory: row });
});

memoryRoutes.post("/memories", async c => {
  const parsed = inputSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
  const result = await createMemory({ userId: currentUserId(c), ...parsed.data });
  return c.json(result, 201);
});

memoryRoutes.put("/memories/:id", async c => {
  const parsed = inputSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
  const uid = currentUserId(c);
  const memoryId = c.req.param("id");
  const existing = db.prepare("SELECT id FROM memories WHERE id=? AND user_id=?").get(memoryId, uid);
  if (!existing) return c.json({ error: "Memory not found" }, 404);
  const timestamp = now();
  db.prepare("UPDATE memories SET content=?,category=?,updated_at=? WHERE id=? AND user_id=?")
    .run(parsed.data.content, parsed.data.category, timestamp, memoryId, uid);
  let indexed = false;
  let warning: string | undefined;
  try {
    await indexMemory({ id: memoryId, userId: uid, ...parsed.data });
    indexed = true;
  } catch (error) {
    warning = error instanceof Error ? error.message : "Vector index unavailable";
  }
  return c.json({ id: memoryId, ...parsed.data, updated_at: timestamp, indexed, ...(warning ? { warning } : {}) });
});

memoryRoutes.post("/memories/search", async c => {
  const parsed = z.object({
    query: z.string().trim().min(1).max(2000),
    limit: z.number().int().min(1).max(20).default(5),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
  const uid = currentUserId(c);
  try {
    const [embedding] = await embed.embed([parsed.data.query]);
    const matches = await vector.query("memory", embedding, parsed.data.limit, { userId: uid });
    return c.json({ matches, mode: "semantic" });
  } catch (error) {
    const terms = parsed.data.query.split(/\s+/).filter(x => x.length > 1).slice(0, 8);
    const conditions = terms.map(() => "content LIKE ?").join(" OR ") || "1=1";
    const rows = db.prepare(`SELECT id,content,category,updated_at FROM memories
      WHERE user_id=? AND (${conditions}) ORDER BY updated_at DESC LIMIT ?`)
      .all(uid, ...terms.map(term => `%${term}%`), parsed.data.limit);
    return c.json({ matches: rows, mode: "keyword", warning: error instanceof Error ? error.message : "Vector search unavailable" });
  }
});

memoryRoutes.delete("/memories/:id", async c => {
  const uid = currentUserId(c);
  const memoryId = c.req.param("id");
  const result = db.prepare("DELETE FROM memories WHERE id=? AND user_id=?").run(memoryId, uid);
  if (Number(result.changes) === 0) return c.json({ error: "Memory not found" }, 404);
  await vector.delete("memory", [memoryId]).catch(error => console.warn("Memory vector cleanup failed:", error));
  return c.json({ ok: true });
});

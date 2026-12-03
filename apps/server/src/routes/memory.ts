import { Hono } from "hono";
import { z } from "zod";
import { db, id, now } from "../storage/database.js";
import { OpenAIEmbeddingProvider } from "../providers/embeddings.js";
import { ChromaVectorStore } from "../vector/chroma-store.js";
const embeddings = new OpenAIEmbeddingProvider(process.env.EMBEDDING_BASE_URL ?? "", process.env.EMBEDDING_API_KEY ?? "", process.env.EMBEDDING_MODEL ?? "");
const vectors = new ChromaVectorStore(process.env.CHROMA_URL ?? "http://localhost:8000", process.env.CHROMA_COLLECTION ?? "aether");
export const memoryRoutes = new Hono();
memoryRoutes.get("/memories", c => c.json({ memories: db.prepare("SELECT * FROM memories ORDER BY updated_at DESC").all() }));
memoryRoutes.post("/memories", async c => {
  const parsed = z.object({ content:z.string().trim().min(1).max(8000), category:z.string().default("general") }).safeParse(await c.req.json().catch(()=>null));
  if (!parsed.success) return c.json({error:"Invalid request"},400);
  const memoryId=id(), timestamp=now();
  db.prepare("INSERT INTO memories(id,content,category,created_at,updated_at) VALUES(?,?,?,?,?)").run(memoryId,parsed.data.content,parsed.data.category,timestamp,timestamp);
  try { const [vector]=await embeddings.embed([parsed.data.content]); await vectors.upsert("memory",[{id:memoryId,vector,document:parsed.data.content,metadata:{category:parsed.data.category}}]); }
  catch (error) { db.prepare("DELETE FROM memories WHERE id=?").run(memoryId); return c.json({error:error instanceof Error?error.message:"Vector indexing failed"},503); }
  return c.json({id:memoryId,...parsed.data,createdAt:timestamp},201);
});
memoryRoutes.post("/memories/search", async c => {
  const parsed=z.object({query:z.string().min(1),limit:z.number().int().min(1).max(20).default(5)}).safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success) return c.json({error:"Invalid request"},400);
  try { const [vector]=await embeddings.embed([parsed.data.query]); return c.json({matches:await vectors.query("memory",vector,parsed.data.limit)}); }
  catch(error){return c.json({error:error instanceof Error?error.message:"Memory search failed"},503);}
});
memoryRoutes.delete("/memories/:id", async c => {
  const id=c.req.param("id"); db.prepare("DELETE FROM memories WHERE id=?").run(id);
  try { await vectors.delete("memory",[id]); } catch { /* SQL deletion remains authoritative. */ }
  return c.json({ok:true});
});

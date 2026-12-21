import { db, now } from "../storage/database.js";
import { embeddingConfig } from "../config/embeddings.js";
import { embedTexts } from "../providers/embeddings.js";
import { ChromaVectorStore } from "./chroma-store.js";
import type { VectorRecord } from "./vector-store.js";

const activeKey = "chroma_active_collection";
let exclusive = false;
let writers = 0;
const waiters = new Set<() => void>();
const wait = () => new Promise<void>(resolve => { waiters.add(resolve); });
const notify = () => { for (const resolve of waiters) resolve(); waiters.clear(); };
export async function withVectorWrite<T>(operation: () => Promise<T>): Promise<T> {
  while (exclusive) await wait();
  writers++;
  try { return await operation(); }
  finally { writers--; if (!writers) notify(); }
}
export async function withVectorRebuild<T>(operation: () => Promise<T>): Promise<T> {
  if (exclusive) throw new Error("A vector index rebuild is already running");
  exclusive = true;
  try {
    while (writers) await wait();
    return await operation();
  } finally { exclusive = false; notify(); }
}
export function getActiveCollectionName() {
  const row = db.prepare("SELECT value FROM app_settings WHERE key=?").get(activeKey) as { value: string } | undefined;
  return row?.value || process.env.CHROMA_COLLECTION || "aether";
}
export function getVectorStore(collectionName = getActiveCollectionName()) {
  return new ChromaVectorStore(process.env.CHROMA_URL ?? "http://localhost:8000", collectionName);
}
export interface RebuildResult { collection: string; previousCollection: string; documents: number; chunks: number; memories: number; episodes: number; dimension: number }
export async function rebuildAllVectorIndexes(onProgress?: (progress: { stage: string; processed: number; total: number }) => void): Promise<RebuildResult> {
  return withVectorRebuild(async () => {
    const previousCollection = getActiveCollectionName();
    const nextCollection = `${(process.env.CHROMA_COLLECTION || "aether").slice(0, 40)}_rebuild_${Date.now().toString(36)}`;
    const target = getVectorStore(nextCollection);
    const chunks = db.prepare(`SELECT c.id,c.content,d.user_id,d.id AS document_id,d.name
      FROM chunks c JOIN documents d ON d.id=c.document_id ORDER BY d.user_id,d.id,c.ordinal`).all() as Array<{id:string;content:string;user_id:string;document_id:string;name:string}>;
    const memories = db.prepare("SELECT id,user_id,content,category FROM memories ORDER BY user_id,id").all() as Array<{id:string;user_id:string;content:string;category:string}>;
    const episodes = db.prepare("SELECT id,user_id,session_id,summary AS content FROM session_memories ORDER BY user_id,session_id").all() as Array<{id:string;user_id:string;session_id:string;content:string}>;
    const dimensionCheck = new Set<number>();
    const total = chunks.length + memories.length + episodes.length;
    let processed = 0;
    onProgress?.({ stage: "preparing", processed, total });
    const index = async (kind: "knowledge" | "memory" | "episode", rows: Array<{id:string;content:string;metadata:Record<string,string>}>) => {
      const cfg = embeddingConfig.get();
      for (let offset = 0; offset < rows.length; offset += cfg.batchSize) {
        const batch = rows.slice(offset, offset + cfg.batchSize);
        const vectors = await embedTexts(batch.map(x => x.content));
        for (const vector of vectors) dimensionCheck.add(vector.length);
        const records: VectorRecord[] = batch.map((row, i) => ({ id: row.id, vector: vectors[i]!, document: row.content, metadata: row.metadata }));
        await target.upsert(kind, records);
        processed += batch.length;
        onProgress?.({ stage: kind, processed, total });
      }
    };
    await index("knowledge", chunks.map(x => ({ id:x.id, content:x.content, metadata:{userId:x.user_id,documentId:x.document_id,name:x.name} })));
    await index("memory", memories.map(x => ({ id:x.id, content:x.content, metadata:{userId:x.user_id,category:x.category} })));
    await index("episode", episodes.map(x => ({ id:x.id, content:x.content, metadata:{userId:x.user_id,sessionId:x.session_id} })));
    if (dimensionCheck.size > 1) throw new Error("Embedding API returned inconsistent vector dimensions during rebuild");
    onProgress?.({ stage: "switching", processed, total });
    db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
      .run(activeKey, nextCollection, now());
    return { collection:nextCollection, previousCollection, documents:(db.prepare("SELECT COUNT(*) AS count FROM documents").get() as {count:number}).count, chunks:chunks.length, memories:memories.length, episodes:episodes.length, dimension:[...dimensionCheck][0] ?? 0 };
  });
}

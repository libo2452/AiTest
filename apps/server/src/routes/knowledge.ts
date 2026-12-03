import { Hono } from "hono";
import { z } from "zod";
import { db, id, now } from "../storage/database.js";
import { OpenAIEmbeddingProvider } from "../providers/embeddings.js";
import { ChromaVectorStore } from "../vector/chroma-store.js";
const embeddings=new OpenAIEmbeddingProvider(process.env.EMBEDDING_BASE_URL??"",process.env.EMBEDDING_API_KEY??"",process.env.EMBEDDING_MODEL??"");
const vectors=new ChromaVectorStore(process.env.CHROMA_URL??"http://localhost:8000",process.env.CHROMA_COLLECTION??"aether");
const split=(text:string,size=900)=>{const out:string[]=[];for(let i=0;i<text.length;i+=size)out.push(text.slice(i,i+size));return out;};
export const knowledgeRoutes=new Hono();
knowledgeRoutes.get("/knowledge/documents",c=>c.json({documents:db.prepare("SELECT id,name,mime_type,status,created_at FROM documents ORDER BY created_at DESC").all()}));
knowledgeRoutes.post("/knowledge/documents",async c=>{
 const parsed=z.object({name:z.string().min(1).max(200),content:z.string().min(1).max(500_000),mimeType:z.string().optional()}).safeParse(await c.req.json().catch(()=>null));
 if(!parsed.success)return c.json({error:"Provide document name and text content"},400);
 const docId=id(), created=now(), parts=split(parsed.data.content);
 db.prepare("INSERT INTO documents(id,name,mime_type,content,status,created_at) VALUES(?,?,?,?,?,?)").run(docId,parsed.data.name,parsed.data.mimeType??"text/plain",parsed.data.content,"indexing",created);
 const chunkIds=parts.map(()=>id());
 db.prepare("BEGIN").run();
 try { parts.forEach((content,i)=>db.prepare("INSERT INTO chunks(id,document_id,content,ordinal) VALUES(?,?,?,?)").run(chunkIds[i],docId,content,i)); db.prepare("COMMIT").run(); }
 catch(e){db.prepare("ROLLBACK").run();throw e;}
 try { const vectorsForChunks=await embeddings.embed(parts); await vectors.upsert("knowledge",parts.map((content,i)=>({id:chunkIds[i],vector:vectorsForChunks[i]!,document:content,metadata:{documentId:docId,name:parsed.data.name,ordinal:i}}))); db.prepare("UPDATE documents SET status='ready' WHERE id=?").run(docId); }
 catch(error){db.prepare("UPDATE documents SET status='index_failed' WHERE id=?").run(docId);return c.json({id:docId,status:"index_failed",error:error instanceof Error?error.message:"Indexing failed"},503);}
 return c.json({id:docId,name:parsed.data.name,chunks:parts.length,status:"ready"},201);
});
knowledgeRoutes.post("/knowledge/search",async c=>{
 const parsed=z.object({query:z.string().min(1),limit:z.number().int().min(1).max(20).default(5)}).safeParse(await c.req.json().catch(()=>null));
 if(!parsed.success)return c.json({error:"Invalid request"},400);
 try{const [vector]=await embeddings.embed([parsed.data.query]);return c.json({matches:await vectors.query("knowledge",vector,parsed.data.limit)});}
 catch(error){return c.json({error:error instanceof Error?error.message:"Search failed"},503);}
});
knowledgeRoutes.delete("/knowledge/documents/:id",async c=>{
 const docId=c.req.param("id"), chunks=db.prepare("SELECT id FROM chunks WHERE document_id=?").all(docId) as Array<{id:string}>;
 await vectors.delete("knowledge",chunks.map(x=>x.id)).catch(()=>{});
 db.prepare("DELETE FROM documents WHERE id=?").run(docId);return c.json({ok:true});
});

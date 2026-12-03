import type { VectorMatch, VectorRecord, VectorStore } from "./vector-store.js";
export class ChromaVectorStore implements VectorStore {
  constructor(private readonly baseUrl: string, private readonly collectionName: string) {}
  private async collection() {
    const base = this.baseUrl.replace(/\/$/, "");
    const response = await fetch(`${base}/api/v2/tenants/default_tenant/databases/default_database/collections`, { headers: { "Content-Type": "application/json" } });
    if (!response.ok) throw new Error(`Chroma collections request failed: ${response.status}`);
    const all = await response.json() as Array<{ id: string; name: string }>;
    const found = all.find(x => x.name === this.collectionName);
    if (found) return found.id;
    const created = await fetch(`${base}/api/v2/tenants/default_tenant/databases/default_database/collections`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: this.collectionName, get_or_create: true }),
    });
    if (!created.ok) throw new Error(`Chroma collection create failed: ${created.status}`);
    return (await created.json() as { id: string }).id;
  }
  async upsert(collection: string, records: VectorRecord[]) {
    if (!records.length) return;
    const id = await this.collection();
    const response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/api/v2/tenants/default_tenant/databases/default_database/collections/${id}/upsert`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: records.map(x=>x.id), embeddings: records.map(x=>x.vector), documents: records.map(x=>x.document), metadatas: records.map(x=>({ ...x.metadata, kind: collection })) }),
    });
    if (!response.ok) throw new Error(`Chroma upsert failed: ${response.status}`);
  }
  async query(collection: string, vector: number[], limit: number, where?: Record<string, unknown>): Promise<VectorMatch[]> {
    const id = await this.collection();
    const response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/api/v2/tenants/default_tenant/databases/default_database/collections/${id}/query`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query_embeddings: [vector], n_results: limit, where: where ? { ...where, kind: collection } : { kind: collection }, include: ["documents","metadatas","distances"] }),
    });
    if (!response.ok) throw new Error(`Chroma query failed: ${response.status}`);
    const data = await response.json() as { ids: string[][]; documents: (string|null)[][]; metadatas: (Record<string, string|number|boolean>|null)[][]; distances: number[][] };
    return (data.ids[0] ?? []).map((recordId,i)=>({ id:recordId, vector:[], document:data.documents[0]?.[i] ?? "", metadata:data.metadatas[0]?.[i] ?? {}, distance:data.distances[0]?.[i] }));
  }
  async delete(collection: string, ids: string[]) {
    if (!ids.length) return;
    const id = await this.collection();
    const response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/api/v2/tenants/default_tenant/databases/default_database/collections/${id}/delete`, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ids,where:{kind:collection}}) });
    if (!response.ok) throw new Error(`Chroma delete failed: ${response.status}`);
  }
}

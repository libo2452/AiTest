export interface VectorRecord { id: string; vector: number[]; document: string; metadata?: Record<string, string | number | boolean> }
export interface VectorMatch extends VectorRecord { distance?: number }
export interface VectorStore {
  upsert(collection: string, records: VectorRecord[]): Promise<void>;
  query(collection: string, vector: number[], limit: number, where?: Record<string, unknown>): Promise<VectorMatch[]>;
  delete(collection: string, ids: string[]): Promise<void>;
}

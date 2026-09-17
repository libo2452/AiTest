import fs from "node:fs";
import path from "node:path";

export interface KnowledgeDoc {
  id: string;
  title: string;
  file: string;
  text: string;
}

export interface KnowledgeHit {
  doc: KnowledgeDoc;
  score: number;
  snippet: string;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 1);
}

/**
 * Lightweight keyword RAG over local markdown files (chapter 21).
 */
export class KnowledgeBase {
  private docs: KnowledgeDoc[] = [];

  constructor(private readonly dir: string) {
    this.reload();
  }

  reload(): number {
    if (!fs.existsSync(this.dir)) {
      fs.mkdirSync(this.dir, { recursive: true });
      this.docs = [];
      return 0;
    }
    const files = fs
      .readdirSync(this.dir)
      .filter((name) => name.endsWith(".md") || name.endsWith(".txt"));
    this.docs = files.map((file) => {
      const full = path.join(this.dir, file);
      const text = fs.readFileSync(full, "utf8");
      const title = text.match(/^#\s+(.+)$/m)?.[1] ?? path.basename(file, path.extname(file));
      return { id: file, title, file: full, text };
    });
    return this.docs.length;
  }

  list(): KnowledgeDoc[] {
    return this.docs;
  }

  search(query: string, limit = 3): KnowledgeHit[] {
    const terms = tokenize(query);
    if (terms.length === 0) return [];
    return this.docs
      .map((doc) => {
        const hay = doc.text.toLowerCase();
        const score = terms.reduce((sum, term) => sum + (hay.split(term).length - 1), 0);
        const idx = hay.indexOf(terms[0]);
        const start = Math.max(0, idx - 40);
        const snippet = doc.text.slice(start, start + 180).replace(/\s+/g, " ").trim();
        return { doc, score, snippet };
      })
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}

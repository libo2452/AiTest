export interface CodegenRequest {
  prompt: string;
  language?: string;
}

/**
 * Deterministic code templates used when no LLM key is configured.
 * Chapter 23 focuses on generation + light validation.
 */
export class CodegenService {
  generate(request: CodegenRequest): { language: string; code: string; notes: string } {
    const prompt = request.prompt.toLowerCase();
    if (prompt.includes("react") || prompt.includes("组件")) {
      return {
        language: "tsx",
        notes: "已生成可运行的 React 函数组件骨架，请按业务补全 props。",
        code: `import { useState } from "react";

export function CounterCard({ title = "计数器" }: { title?: string }) {
  const [count, setCount] = useState(0);
  return (
    <section className="card">
      <h2>{title}</h2>
      <p>当前值：{count}</p>
      <button type="button" onClick={() => setCount((n) => n + 1)}>
        +1
      </button>
    </section>
  );
}
`,
      };
    }

    if (prompt.includes("修复") || prompt.includes("bug") || prompt.includes("error")) {
      return {
        language: "ts",
        notes: "常见空值访问修复：先收窄类型再读取字段。",
        code: `function readTitle(input: { title?: string } | null | undefined): string {
  if (!input?.title) {
    throw new Error("title is required");
  }
  return input.title.trim();
}
`,
      };
    }

    return {
      language: request.language ?? "ts",
      notes: "已生成 TypeScript 工具函数模板。",
      code: `export function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\\u4e00-\\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
`,
    };
  }

  validate(code: string): string[] {
    const issues: string[] = [];
    const pairs: Array<[string, string]> = [
      ["{", "}"],
      ["(", ")"],
      ["[", "]"],
    ];
    for (const [open, close] of pairs) {
      const delta = code.split(open).length - code.split(close).length;
      if (delta !== 0) issues.push(`括号不配对: ${open}${close}`);
    }
    return issues;
  }
}

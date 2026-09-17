export interface ChatTurn {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface LlmChunk {
  text: string;
}

/**
 * Optional Gemini streaming. Falls back to local chunking when no key is present.
 */
export class LlmClient {
  constructor(private readonly apiKey: string) {}

  get enabled(): boolean {
    return Boolean(this.apiKey);
  }

  async *stream(messages: ChatTurn[], system: string): AsyncGenerator<LlmChunk> {
    if (!this.apiKey) {
      throw new Error("GEMINI_API_KEY is empty");
    }

    const contents = messages
      .filter((item) => item.role !== "system")
      .map((item) => ({
        role: item.role === "assistant" ? "model" : "user",
        parts: [{ text: item.content }],
      }));

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse&key=${encodeURIComponent(this.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: system }] },
          contents,
        }),
      },
    );

    if (!response.ok || !response.body) {
      const detail = await response.text();
      throw new Error(`Gemini request failed: ${response.status} ${detail.slice(0, 240)}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const line = block
          .split("\n")
          .filter((item) => item.startsWith("data:"))
          .map((item) => item.slice(5).trim())
          .join("");
        if (!line || line === "[DONE]") continue;
        try {
          const json = JSON.parse(line) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text = json.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
          if (text) yield { text };
        } catch {
          // Ignore keep-alive or partial JSON frames.
        }
      }
    }
  }
}

export async function* chunkText(text: string, size = 18): AsyncGenerator<LlmChunk> {
  for (let i = 0; i < text.length; i += size) {
    yield { text: text.slice(i, i + size) };
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
}

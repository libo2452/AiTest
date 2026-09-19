export interface LlmChunk {
  text: string;
}

export async function* chunkText(text: string, size = 18): AsyncGenerator<LlmChunk> {
  for (let i = 0; i < text.length; i += size) {
    yield { text: text.slice(i, i + size) };
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
}

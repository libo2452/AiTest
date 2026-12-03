import type { NormalizedMessage } from "./types.js";
export interface InboundEnvelope { channel?: string; sourceType?: NormalizedMessage["sourceType"]; text: string; id?: string; metadata?: Record<string, unknown>; }
export function normalizeMessage(input: InboundEnvelope): NormalizedMessage {
  const text = input.text.trim();
  if (!text) throw new Error("Message text cannot be empty");
  return { id: input.id ?? crypto.randomUUID(), channel: input.channel ?? "web", sourceType: input.sourceType ?? "chat", text, receivedAt: new Date().toISOString(), metadata: input.metadata ?? {} };
}

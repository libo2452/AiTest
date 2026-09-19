export interface OpenCodeHealth {
  healthy: boolean;
  version?: string;
  error?: string;
}

export interface OpenCodeSession {
  id: string;
  title?: string;
}

export interface OpenCodeChunk {
  text: string;
}

export interface OpenCodeClientOptions {
  baseUrl: string;
  username?: string;
  password?: string;
  directory?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface PromptInput {
  sessionId: string;
  text: string;
  system?: string;
}

interface OpenCodeEvent {
  type?: string;
  properties?: {
    sessionID?: string;
    messageID?: string;
    partID?: string;
    field?: string;
    delta?: string;
    part?: {
      id?: string;
      type?: string;
      text?: string;
      sessionID?: string;
    };
    info?: { id?: string; role?: string };
  };
  payload?: OpenCodeEvent;
}

/**
 * HTTP client for `opencode serve`.
 * Prefers prompt_async + GET /event, falls back to blocking POST /session/:id/message.
 */
export class OpenCodeClient {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: OpenCodeClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 120_000;
  }

  get enabled(): boolean {
    return Boolean(this.options.baseUrl);
  }

  get baseUrl(): string {
    return this.options.baseUrl.replace(/\/$/, "");
  }

  async health(): Promise<OpenCodeHealth> {
    try {
      const response = await this.request("/global/health", { method: "GET" });
      const body = (await response.json()) as { healthy?: boolean; version?: string };
      return {
        healthy: Boolean(body.healthy ?? response.ok),
        version: body.version,
      };
    } catch (error) {
      return {
        healthy: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async createSession(title?: string): Promise<OpenCodeSession> {
    const response = await this.request("/session", {
      method: "POST",
      body: JSON.stringify(title ? { title } : {}),
    });
    const body = (await response.json()) as OpenCodeSession & { id?: string };
    if (!body.id) {
      throw new Error("OpenCode create session did not return id");
    }
    return { id: body.id, title: body.title ?? title };
  }

  async *promptStream(input: PromptInput): AsyncGenerator<OpenCodeChunk> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
      try {
        reader = await this.openEventReader(controller.signal);
      } catch {
        reader = null;
      }
      const posted = await this.submitPrompt(input, controller.signal);
      if (posted.text) {
        if (posted.text.length > 0) yield { text: posted.text };
        return;
      }

      if (!reader) {
        throw new Error("OpenCode SSE /event 不可用，且未拿到阻塞回复");
      }

      let emitted = "";
      const partText = new Map<string, string>();
      for await (const raw of this.readEventFrames(reader, controller.signal)) {
        const event = unwrapEvent(raw);
        if (!event.type || !matchSession(event, input.sessionId)) continue;

        if (event.type === "session.error") {
          throw new Error("OpenCode session error");
        }

        const delta = extractDelta(event, partText);
        if (delta) {
          emitted += delta;
          yield { text: delta };
        }

        if (isIdle(event)) break;
      }

      if (!emitted) {
        const finalText = await this.latestAssistantText(input.sessionId, controller.signal);
        if (finalText) yield { text: finalText };
      }
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`OpenCode request timed out after ${this.timeoutMs}ms`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  private async submitPrompt(
    input: PromptInput,
    signal: AbortSignal,
  ): Promise<{ text?: string }> {
    const body = JSON.stringify({
      system: input.system,
      parts: [{ type: "text", text: input.text }],
    });

    const asyncRes = await this.request(`/session/${input.sessionId}/prompt_async`, {
      method: "POST",
      body,
      signal,
      allowStatuses: [200, 204, 404],
    });
    if (asyncRes.status !== 404) return {};

    const blocking = await this.request(`/session/${input.sessionId}/message`, {
      method: "POST",
      body,
      signal,
    });
    const payload = (await blocking.json()) as {
      parts?: Array<{ type?: string; text?: string }>;
    };
    return { text: collectTextParts(payload.parts) };
  }

  private async latestAssistantText(sessionId: string, signal: AbortSignal): Promise<string> {
    const response = await this.request(`/session/${sessionId}/message?limit=20`, {
      method: "GET",
      signal,
    });
    const rows = (await response.json()) as Array<{
      info?: { role?: string };
      parts?: Array<{ type?: string; text?: string }>;
    }>;
    const last = [...rows].reverse().find((row) => row.info?.role === "assistant");
    return collectTextParts(last?.parts);
  }

  private async openEventReader(signal: AbortSignal): Promise<ReadableStreamDefaultReader<Uint8Array>> {
    const response = await this.request("/event", { method: "GET", signal, stream: true });
    if (!response.body) {
      throw new Error("OpenCode /event did not return a stream");
    }
    return response.body.getReader();
  }

  private async *readEventFrames(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    signal: AbortSignal,
  ): AsyncGenerator<OpenCodeEvent> {
    const decoder = new TextDecoder();
    let buffer = "";
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        const data = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("");
        if (!data || data === "[DONE]") continue;
        try {
          yield JSON.parse(data) as OpenCodeEvent;
        } catch {
          // ignore malformed keep-alives
        }
      }
    }
  }

  private async request(
    path: string,
    init: RequestInit & { allowStatuses?: number[]; stream?: boolean } = {},
  ): Promise<Response> {
    const headers = new Headers(init.headers);
    if (!init.stream) headers.set("Content-Type", "application/json");
    headers.set("Accept", init.stream ? "text/event-stream" : "application/json");
    if (this.options.password) {
      const username = this.options.username || "opencode";
      headers.set(
        "Authorization",
        `Basic ${Buffer.from(`${username}:${this.options.password}`).toString("base64")}`,
      );
    }

    const url = new URL(`${this.baseUrl}${path}`);
    if (this.options.directory) {
      url.searchParams.set("directory", this.options.directory);
    }

    const response = await this.fetchImpl(url.toString(), {
      ...init,
      headers,
    });
    const allowed = init.allowStatuses ?? [];
    if (!response.ok && !allowed.includes(response.status)) {
      const detail = await response.text().catch(() => "");
      throw new Error(`OpenCode ${init.method ?? "GET"} ${path} failed: ${response.status} ${detail.slice(0, 240)}`);
    }
    return response;
  }
}

export function collectTextParts(parts?: Array<{ type?: string; text?: string }>): string {
  return (parts ?? [])
    .filter((part) => part.type === "text" && part.text)
    .map((part) => part.text ?? "")
    .join("");
}

function unwrapEvent(event: OpenCodeEvent): OpenCodeEvent {
  return event.payload?.type ? event.payload : event;
}

function matchSession(event: OpenCodeEvent, sessionId: string): boolean {
  const props = event.properties;
  const id = props?.sessionID ?? props?.part?.sessionID;
  return !id || id === sessionId;
}

function isIdle(event: OpenCodeEvent): boolean {
  return event.type === "session.idle" || event.type === "session.status.idle";
}

function extractDelta(event: OpenCodeEvent, partText: Map<string, string>): string {
  if (event.type === "message.part.delta") {
    const field = event.properties?.field;
    if (field && field !== "text") return "";
    return event.properties?.delta ?? "";
  }
  if (event.type === "message.part.updated") {
    const part = event.properties?.part;
    if (!part || part.type !== "text" || typeof part.text !== "string" || !part.id) return "";
    const previous = partText.get(part.id) ?? "";
    partText.set(part.id, part.text);
    return part.text.startsWith(previous) ? part.text.slice(previous.length) : "";
  }
  return "";
}

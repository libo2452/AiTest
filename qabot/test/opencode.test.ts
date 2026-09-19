import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { OpenCodeClient } from "../src/services/opencode.ts";

function listen(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

describe("OpenCodeClient", () => {
  let url = "";
  let close = async () => {};

  before(async () => {
    const mock = await listen((req, res) => {
      const path = req.url ?? "";
      if (req.method === "GET" && path.startsWith("/global/health")) {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ healthy: true, version: "test" }));
        return;
      }
      if (req.method === "POST" && path === "/session") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ id: "ses_1", title: "demo" }));
        return;
      }
      if (req.method === "POST" && path === "/session/ses_1/prompt_async") {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method === "GET" && path.startsWith("/event")) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ type: "server.connected" })}\n\n`);
        setTimeout(() => {
          res.write(
            `data: ${JSON.stringify({
              type: "message.part.delta",
              properties: { sessionID: "ses_1", field: "text", delta: "hello from opencode" },
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({
              type: "session.idle",
              properties: { sessionID: "ses_1" },
            })}\n\n`,
          );
          res.end();
        }, 15);
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    url = mock.url;
    close = mock.close;
  });

  after(async () => {
    await close();
  });

  it("checks health and streams SSE deltas", async () => {
    const client = new OpenCodeClient({ baseUrl: url, timeoutMs: 5000 });
    const health = await client.health();
    assert.equal(health.healthy, true);
    const session = await client.createSession("demo");
    assert.equal(session.id, "ses_1");
    let text = "";
    for await (const chunk of client.promptStream({ sessionId: session.id, text: "hi" })) {
      text += chunk.text;
    }
    assert.equal(text, "hello from opencode");
  });

  it("falls back to blocking /message when prompt_async is missing", async () => {
    const mock = await listen((req, res) => {
      if (req.method === "POST" && (req.url ?? "").endsWith("/prompt_async")) {
        res.statusCode = 404;
        res.end();
        return;
      }
      if (req.method === "POST" && (req.url ?? "").endsWith("/message")) {
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            info: { role: "assistant" },
            parts: [{ type: "text", text: "blocked reply" }],
          }),
        );
        return;
      }
      if (req.method === "GET" && (req.url ?? "").startsWith("/event")) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    try {
      const client = new OpenCodeClient({ baseUrl: mock.url, timeoutMs: 5000 });
      let text = "";
      for await (const chunk of client.promptStream({ sessionId: "ses_x", text: "hi" })) {
        text += chunk.text;
      }
      assert.equal(text, "blocked reply");
    } finally {
      await mock.close();
    }
  });
});

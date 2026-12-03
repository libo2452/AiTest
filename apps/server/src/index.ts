import "dotenv/config";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import type { HealthResponse } from "@aether/shared";

const app = new Hono();

app.get("/api/health", (c) => {
  const response: HealthResponse = {
    status: "ok",
    service: "aether-server",
    timestamp: new Date().toISOString(),
  };

  return c.json(response);
});

const port = Number(process.env.PORT ?? 8787);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Aether API listening on http://localhost:${info.port}`);
});

export { app };

import { Hono } from "hono";
import { fileURLToPath } from "node:url";
import { serviceRegistry, serviceSchema } from "../context/service-registry.js";

const configFile = fileURLToPath(new URL("../../../../config/context/services.yaml", import.meta.url));
let loading: Promise<void> | undefined;
async function ensureLoaded() { loading ??= serviceRegistry.load(configFile); await loading; }
export const serviceRoutes = new Hono();

serviceRoutes.get("/services", async c => {
  try { await ensureLoaded(); return c.json({ services: serviceRegistry.list() }); }
  catch (error) { return c.json({ error: error instanceof Error ? error.message : "Service registry unavailable" }, 500); }
});
serviceRoutes.get("/services/:id", async c => {
  try { await ensureLoaded(); const service = serviceRegistry.find(c.req.param("id")); return service ? c.json({ service }) : c.json({ error: "Service not found" }, 404); }
  catch (error) { return c.json({ error: error instanceof Error ? error.message : "Service lookup failed" }, 500); }
});
serviceRoutes.post("/services", async c => {
  try {
    await ensureLoaded();
    const parsed = serviceSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid service definition", details: parsed.error.flatten() }, 400);
    if (serviceRegistry.find(parsed.data.id)) return c.json({ error: "Service ID already exists" }, 409);
    return c.json({ service: serviceRegistry.save(parsed.data) }, 201);
  } catch (error) { return c.json({ error: error instanceof Error ? error.message : "Service create failed" }, 400); }
});
serviceRoutes.put("/services/:id", async c => {
  try {
    await ensureLoaded();
    const parsed = serviceSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid service definition", details: parsed.error.flatten() }, 400);
    if (parsed.data.id !== c.req.param("id")) return c.json({ error: "Path ID and service ID must match" }, 400);
    if (!serviceRegistry.find(parsed.data.id)) return c.json({ error: "Service not found" }, 404);
    return c.json({ service: serviceRegistry.save(parsed.data) });
  } catch (error) { return c.json({ error: error instanceof Error ? error.message : "Service update failed" }, 400); }
});
serviceRoutes.delete("/services/:id", async c => {
  try {
    await ensureLoaded();
    return serviceRegistry.remove(c.req.param("id")) ? c.json({ ok: true }) : c.json({ error: "Service not found" }, 404);
  } catch (error) { return c.json({ error: error instanceof Error ? error.message : "Service delete failed" }, 500); }
});

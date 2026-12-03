import { Hono } from "hono";
import { events } from "../storage/repositories.js";
export const observabilityRoutes = new Hono();
observabilityRoutes.get("/events", (c) => c.json({ events: events.list(c.req.query("sessionId")) }));

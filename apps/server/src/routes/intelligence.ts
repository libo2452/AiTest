import { Hono } from "hono";
import { fileURLToPath } from "node:url";
import { normalizeMessage } from "../intent/normalizer.js";
import { IntentClassifier } from "../intent/classifier.js";
import { IntentRouter } from "../intent/router.js";
import { WorkflowRegistry } from "../workflows/registry.js";
const classifier = new IntentClassifier();
const router = new IntentRouter();
const workflows = new WorkflowRegistry();
const definitionsDirectory = fileURLToPath(new URL("../workflows/definitions/", import.meta.url));
let loadPromise: Promise<void> | undefined;
async function ensureWorkflows() { loadPromise ??= workflows.loadYamlDirectory(definitionsDirectory); await loadPromise; }
export const intelligenceRoutes = new Hono();
intelligenceRoutes.post("/intent/analyze", async c => {
 const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
 if (!body || typeof body.text !== "string") return c.json({ error: "text is required" }, 400);
 try {
  const message = normalizeMessage({ text: body.text, channel: typeof body.channel === "string" ? body.channel : "api", sourceType: body.sourceType === "webhook" || body.sourceType === "alert" || body.sourceType === "github" || body.sourceType === "schedule" ? body.sourceType : "chat", metadata: body.metadata && typeof body.metadata === "object" ? body.metadata as Record<string, unknown> : {} });
  const intent = classifier.classify(message);
  const decision = router.route(intent);
  await ensureWorkflows();
  const workflow = decision.workflowId ? workflows.get(decision.workflowId) : workflows.findByIntent(intent.intent);
  return c.json({ message, intent, decision: { ...decision, workflowId: workflow?.id }, workflow: workflow ?? null });
 } catch (error) { return c.json({ error: error instanceof Error ? error.message : "Intent analysis failed" }, 400); }
});
intelligenceRoutes.get("/workflows", async c => {
 try { await ensureWorkflows(); return c.json({ workflows: workflows.list() }); }
 catch (error) { return c.json({ error: error instanceof Error ? error.message : "Workflow loading failed" }, 500); }
});

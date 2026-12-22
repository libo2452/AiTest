import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Hono } from "hono";
import { requireConfiguredAuth } from "../middleware/auth.js";
import { db, id, now } from "../storage/database.js";
import { messages } from "../storage/repositories.js";
import { sessionRoutes } from "./sessions.js";
import { memoryRoutes } from "./memory.js";
import { knowledgeRoutes } from "./knowledge.js";
import { taskRoutes } from "./tasks.js";
import { workflowRoutes } from "./workflows.js";
import { triggerRoutes } from "./triggers.js";
import { chatRoutes } from "./chat.js";
import { deploymentRoutes } from "./deployment.js";
import { observabilityRoutes } from "./observability.js";

const previousEnv = {
  NODE_ENV: process.env.NODE_ENV,
  REQUIRE_AUTH: process.env.REQUIRE_AUTH,
  SESSION_SECRET: process.env.SESSION_SECRET,
};
process.env.NODE_ENV = "production";
process.env.REQUIRE_AUTH = "true";
process.env.SESSION_SECRET = "security-isolation-test-secret";

const app = new Hono();
app.use("/api/*", requireConfiguredAuth);
app.route("/api", sessionRoutes);
app.route("/api", memoryRoutes);
app.route("/api", knowledgeRoutes);
app.route("/api", taskRoutes);
app.route("/api", workflowRoutes);
app.route("/api", triggerRoutes);
app.route("/api", chatRoutes);
app.route("/api", deploymentRoutes);
app.route("/api", observabilityRoutes);

function cookie(userId: string) {
  const signature = createHmac("sha256", process.env.SESSION_SECRET!).update(userId).digest("hex");
  return "aether_session=" + userId + "." + signature;
}
function request(path: string, userId?: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (userId) headers.set("Cookie", cookie(userId));
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return app.request("http://localhost/api" + path, { ...init, headers });
}
function json(body: unknown): string {
  return JSON.stringify(body);
}

after(() => {
  for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("production API rejects missing and tampered session cookies", async () => {
  const anonymous = await app.request("http://localhost/api/sessions");
  assert.equal(anonymous.status, 401);
  const tampered = await app.request("http://localhost/api/sessions", {
    headers: { Cookie: "aether_session=someone.invalid-signature" },
  });
  assert.equal(tampered.status, 401);
  const authenticated = await request("/sessions", "auth-user");
  assert.equal(authenticated.status, 200);
});

test("user-owned sessions, memories, documents, tasks, triggers and workflow traces are isolated", async () => {
  const userA = "tenant-a-" + id();
  const userB = "tenant-b-" + id();
  const stamp = now();
  const created: { sessionA?: string; sessionB?: string; memoryA?: string; memoryB?: string; documentA?: string; documentB?: string; taskA?: string; taskB?: string; triggerA?: string; triggerB?: string; runA?: string; runB?: string; jobA?: string; jobB?: string } = {};
  try {
    const sessionAResponse = await request("/sessions", userA, { method: "POST", body: json({ title: "Private session A" }) });
    const sessionBResponse = await request("/sessions", userB, { method: "POST", body: json({ title: "Private session B" }) });
    assert.equal(sessionAResponse.status, 201);
    assert.equal(sessionBResponse.status, 201);
    created.sessionA = String(((await sessionAResponse.json()) as any).session.id);
    created.sessionB = String(((await sessionBResponse.json()) as any).session.id);
    messages.add(created.sessionA, "user", "tenant-private-message-A");
    messages.add(created.sessionB, "user", "tenant-private-message-B");

    const messageSearchA = ((await (await request("/messages/search?q=tenant-private-message", userA)).json()) as any);
    assert.equal(messageSearchA.total, 1);
    assert.ok(messageSearchA.messages[0].content.includes("message-A"));
    const messageExportA = await request("/messages/export.csv?q=tenant-private-message", userA);
    const messageCsvA = await messageExportA.text();
    assert.equal(messageExportA.status, 200, messageCsvA);
    assert.ok((messageExportA.headers.get("content-type") ?? "").includes("text/csv"));
    assert.ok(messageCsvA.includes("tenant-private-message-A"), "CSV export did not include the caller message: " + JSON.stringify(messageCsvA));
    assert.ok(!messageCsvA.includes("tenant-private-message-B"));

    const ownSessions = await request("/sessions", userA);
    const ownSessionIds = ((await ownSessions.json()) as any).sessions.map((item: any) => item.id);
    assert.ok(ownSessionIds.includes(created.sessionA));
    assert.ok(!ownSessionIds.includes(created.sessionB));
    assert.equal((await request("/sessions/" + created.sessionB + "/messages", userA)).status, 404);

    created.memoryA = id();
    created.memoryB = id();
    for (const [memoryId, owner, value] of [[created.memoryA, userA, "only A"], [created.memoryB, userB, "only B"]] as const) {
      db.prepare("INSERT INTO memories(id,user_id,content,category,created_at,updated_at) VALUES(?,?,?,'general',?,?)").run(memoryId, owner, value, stamp, stamp);
    }
    const memoriesA = ((await (await request("/memories", userA)).json()) as any).memories;
    assert.ok(memoriesA.some((item: any) => item.id === created.memoryA));
    assert.ok(!memoriesA.some((item: any) => item.id === created.memoryB));
    assert.equal((await request("/memories/" + created.memoryB, userA)).status, 404);

    created.documentA = id();
    created.documentB = id();
    for (const [documentId, owner, name] of [[created.documentA, userA, "tenant-a.txt"], [created.documentB, userB, "tenant-b.txt"]] as const) {
      db.prepare("INSERT INTO documents(id,user_id,name,mime_type,content,status,created_at) VALUES(?,?,?,'text/plain','private','ready',?)").run(documentId, owner, name, stamp);
    }
    const documentsA = ((await (await request("/knowledge/documents", userA)).json()) as any).documents;
    assert.ok(documentsA.some((item: any) => item.id === created.documentA));
    assert.ok(!documentsA.some((item: any) => item.id === created.documentB));
    assert.equal((await request("/knowledge/documents/" + created.documentB, userA)).status, 404);

    created.taskA = id();
    created.taskB = id();
    for (const [taskId, owner, goal] of [[created.taskA, userA, "A private task"], [created.taskB, userB, "B private task"]] as const) {
      db.prepare("INSERT INTO tasks(id,user_id,goal,status,created_at,updated_at) VALUES(?,?,?,'planned',?,?)").run(taskId, owner, goal, stamp, stamp);
    }
    const tasksA = ((await (await request("/tasks", userA)).json()) as any).tasks;
    assert.ok(tasksA.some((item: any) => item.id === created.taskA));
    assert.ok(!tasksA.some((item: any) => item.id === created.taskB));
    assert.equal((await request("/tasks/" + created.taskB, userA)).status, 404);

    created.triggerA = id();
    created.triggerB = id();
    for (const [triggerId, owner, name] of [[created.triggerA, userA, "A trigger"], [created.triggerB, userB, "B trigger"]] as const) {
      const definition = { name, type: "manual", workflowId: "test-incident", enabled: true, prompt: "test", environment: "test", notification: "none" };
      db.prepare("INSERT INTO triggers(id,user_id,name,type,enabled,workflow_id,definition,created_at,updated_at) VALUES(?,?,?,'manual',1,'test-incident',?,?,?)").run(triggerId, owner, name, json(definition), stamp, stamp);
    }
    const triggersA = ((await (await request("/triggers", userA)).json()) as any).triggers;
    assert.ok(triggersA.some((item: any) => item.id === created.triggerA));
    assert.ok(!triggersA.some((item: any) => item.id === created.triggerB));
    assert.equal((await request("/triggers/" + created.triggerB, userA, { method: "DELETE" })).status, 404);
    const triggersB = ((await (await request("/triggers", userB)).json()) as any).triggers;
    assert.ok(triggersB.some((item: any) => item.id === created.triggerB));

    for (const [owner, sessionId, runKey, jobKey] of [[userA, created.sessionA!, "runA", "jobA"], [userB, created.sessionB!, "runB", "jobB"]] as const) {
      const runId = id();
      const jobId = id();
      created[runKey] = runId;
      created[jobKey] = jobId;
      db.prepare("INSERT INTO runs(id,session_id,agent_id,status,started_at) VALUES(?,?,?,'running',?)").run(runId, sessionId, "assistant", stamp);
      db.prepare("INSERT INTO workflow_jobs(id,run_id,session_id,user_id,workflow_id,message,environment,status,attempts,created_at,updated_at,checkpoint_json) VALUES(?,?,?,?,?,?,'test','queued',1,?,?, '{}')").run(jobId, runId, sessionId, owner, "test-incident", "private test run", stamp, stamp);
      db.prepare("INSERT INTO events(id,run_id,session_id,type,payload,created_at) VALUES(?,?,?,'workflow.run.started',?,?)").run(id(), runId, sessionId, json({ workflowId: "test-incident" }), stamp);
      db.prepare("INSERT INTO events(id,run_id,session_id,type,payload,created_at) VALUES(?,?,?,'workflow.step.started',?,?)").run(id(), runId, sessionId, json({ workflowId: "test-incident", stepId: "private-step" }), stamp);
    }
    const historyA = ((await (await request("/workflows/runs", userA)).json()) as any).runs;
    assert.ok(historyA.some((item: any) => item.run_id === created.runA));
    assert.ok(!historyA.some((item: any) => item.run_id === created.runB));
    assert.equal((await request("/workflows/runs/" + created.runB, userA)).status, 404);
    assert.equal((await request("/workflows/runs/" + created.runB + "/status", userA)).status, 404);
    assert.equal((await request("/workflows/runs/" + created.runA, userA)).status, 200);
  } finally {
    for (const jobId of [created.jobA, created.jobB]) if (jobId) db.prepare("DELETE FROM workflow_jobs WHERE id=?").run(jobId);
    for (const runId of [created.runA, created.runB]) if (runId) {
      db.prepare("DELETE FROM events WHERE run_id=?").run(runId);
      db.prepare("DELETE FROM runs WHERE id=?").run(runId);
    }
    for (const triggerId of [created.triggerA, created.triggerB]) if (triggerId) {
      db.prepare("DELETE FROM trigger_runs WHERE trigger_id=?").run(triggerId);
      db.prepare("DELETE FROM triggers WHERE id=?").run(triggerId);
    }
    for (const idValue of [created.memoryA, created.memoryB]) if (idValue) db.prepare("DELETE FROM memories WHERE id=?").run(idValue);
    for (const idValue of [created.documentA, created.documentB]) if (idValue) db.prepare("DELETE FROM documents WHERE id=?").run(idValue);
    for (const idValue of [created.taskA, created.taskB]) if (idValue) db.prepare("DELETE FROM tasks WHERE id=?").run(idValue);
    for (const idValue of [created.sessionA, created.sessionB]) if (idValue) db.prepare("DELETE FROM sessions WHERE id=?").run(idValue);
  }
});

test("deployment creation, listing and approval are tenant-scoped and production stays gated", async () => {
  const userA = "deploy-a-" + id();
  const userB = "deploy-b-" + id();
  const suffix = id().replaceAll("-", "").slice(0, 12);
  const serviceId = "security-test-" + suffix;
  const runIds: string[] = [];
  const stamp = now();
  const definition = {
    id: serviceId,
    name: "Security test deployment service",
    psaId: "PSA_TEST",
    repositoryUrl: "https://example.test/repository.git",
    repositorySubdirectory: "",
    environments: { PROD: { pipelineId: "PIPE_PROD", branch: "main" } },
    enabled: true,
    createdAt: stamp,
    updatedAt: stamp,
  };
  db.prepare("INSERT INTO deployment_services(id,definition,updated_at) VALUES(?,?,?)").run(serviceId, json(definition), stamp);
  const payload = { serviceId, type: "bug", sourceId: "SECURITY-TEST", environment: "PROD", idempotencyKey: "shared-key-" + suffix };
  try {
    const first = await request("/deployments/runs", userA, { method: "POST", body: json(payload) });
    assert.equal(first.status, 201);
    const firstBody = (await first.json()) as any;
    assert.equal(firstBody.run.status, "awaiting_approval");
    assert.match(firstBody.message, /人工审批/);
    runIds.push(firstBody.run.id);

    const second = await request("/deployments/runs", userB, { method: "POST", body: json(payload) });
    assert.equal(second.status, 201);
    const secondBody = (await second.json()) as any;
    assert.equal(secondBody.run.status, "awaiting_approval");
    assert.notEqual(secondBody.run.id, firstBody.run.id);
    runIds.push(secondBody.run.id);

    const listA = ((await (await request("/deployments/runs", userA)).json()) as any).runs;
    const listB = ((await (await request("/deployments/runs", userB)).json()) as any).runs;
    assert.ok(listA.some((item: any) => item.id === firstBody.run.id));
    assert.ok(!listA.some((item: any) => item.id === secondBody.run.id));
    assert.ok(listB.some((item: any) => item.id === secondBody.run.id));
    assert.ok(!listB.some((item: any) => item.id === firstBody.run.id));
    assert.equal((await request("/deployments/runs/" + firstBody.run.id, userB)).status, 404);
    assert.equal((await request("/deployments/runs/" + firstBody.run.id + "/approval", userB, { method: "POST", body: json({ approved: false }) })).status, 404);
    assert.equal((await request("/deployments/runs/" + firstBody.run.id + "/refresh", userB, { method: "POST" })).status, 404);

    const trace = await request("/deployments/runs/" + firstBody.run.id, userA);
    assert.equal(trace.status, 200);
    const traceBody = (await trace.json()) as any;
    assert.ok(traceBody.events.some((event: any) => event.type === "deployment.created"));

    const rejected = await request("/deployments/runs/" + firstBody.run.id + "/approval", userA, { method: "POST", body: json({ approved: false, reason: "test rejection" }) });
    assert.equal(rejected.status, 200);
    assert.equal((await rejected.json() as any).status, "rejected");
    const secondApproval = await request("/deployments/runs/" + firstBody.run.id + "/approval", userA, { method: "POST", body: json({ approved: true }) });
    assert.equal(secondApproval.status, 409);

    const overviewA = (await (await request("/deployments/overview", userA)).json()) as any;
    const overviewB = (await (await request("/deployments/overview", userB)).json()) as any;
    assert.ok(overviewA.recentRuns.some((item: any) => item.id === firstBody.run.id));
    assert.ok(!overviewA.recentRuns.some((item: any) => item.id === secondBody.run.id));
    assert.ok(overviewB.recentRuns.some((item: any) => item.id === secondBody.run.id));
  } finally {
    for (const runId of runIds) db.prepare("DELETE FROM deployment_runs WHERE id=?").run(runId);
    db.prepare("DELETE FROM deployment_services WHERE id=?").run(serviceId);
  }
});

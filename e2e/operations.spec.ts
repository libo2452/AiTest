import { test, expect } from "@playwright/test";

type ApiRoute = Parameters<Parameters<typeof test>[0]>[0];

const json = (data: unknown) => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify(data),
});

async function installBaseApi(page: import("@playwright/test").Page) {
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    if (path === "/health") return route.fulfill(json({ status: "ok" }));
    if (path === "/sessions") return route.fulfill(json({ sessions: [] }));
    if (path === "/auth/me") return route.fulfill(json({ user: null }));
    return route.fulfill(json({}));
  });
}

test("Workflow editor saves, previews and submits a manual background run", async ({ page }) => {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const workflow = {
    id: "demo-workflow",
    name: "Demo Workflow",
    trigger: { intents: ["test"] },
    context: { environment: "test" },
    steps: [{ id: "summarize", type: "agent", agent: "assistant" }],
    output: { format: "text" },
  };

  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, "");
    const method = request.method();
    const body = request.postDataJSON();
    calls.push({ method, path, body });

    if (path === "/health") return route.fulfill(json({ status: "ok" }));
    if (path === "/sessions") return route.fulfill(json({ sessions: [] }));
    if (path === "/auth/me") return route.fulfill(json({ user: null }));
    if (path === "/workflows" && method === "GET") return route.fulfill(json({ workflows: [workflow] }));
    if (path === "/workflows/demo-workflow" && method === "GET") {
      return route.fulfill(json({ workflow, yaml: "id: demo-workflow\nname: Demo Workflow" }));
    }
    if (path === "/workflows/runs" && method === "GET") return route.fulfill(json({ runs: [] }));
    if (path === "/skills") return route.fulfill(json({ skills: [] }));
    if (path === "/agents") return route.fulfill(json({ agents: [{ id: "assistant", name: "Assistant" }] }));
    if (path === "/intent/rules") return route.fulfill(json({ rules: [] }));
    if (path === "/plugins/catalog") return route.fulfill(json({ capabilities: [] }));
    if (path === "/workflows/validate" && method === "POST") return route.fulfill(json({ valid: true, workflow: body.workflow }));
    if (path === "/workflows/demo-workflow" && method === "PUT") return route.fulfill(json({ workflow: body.workflow }));
    if (path === "/workflows/demo-workflow/preview") {
      return route.fulfill(json({
        preview: true, executed: false, workflowId: workflow.id, environment: "test", mode: "automatic",
        steps: [{ ordinal: 1, id: "summarize", type: "agent", agent: "assistant", onError: "stop", sideEffectRisk: "no external call during preview" }],
        safetyNotes: ["Preview does not execute external actions."],
      }));
    }
    if (path === "/workflows/demo-workflow/runs" && method === "POST") {
      return route.fulfill({ status: 202, ...json({ runId: "run-123", jobId: "job-123", workflowId: workflow.id, status: "queued" }) });
    }
    if (path === "/workflows/runs/run-123") {
      return route.fulfill(json({
        runId: "run-123", sessionId: "session-123",
        job: { status: "queued", attempts: 1, created_at: "2026-12-22T00:00:00.000Z", checkpoint: {} },
        steps: [], events: [],
      }));
    }
    return route.fulfill(json({}));
  });

  await page.goto("/#/workflows");
  await expect(page.getByRole("heading", { name: "Workflow 可视化管理" })).toBeVisible();
  await expect(page.getByLabel("名称")).toHaveValue("Demo Workflow");

  await page.getByLabel("名称").fill("Demo Workflow Updated");
  await page.getByRole("button", { name: "保存 Workflow" }).click();
  await expect.poll(() => calls.some(call => call.method === "PUT" && call.path === "/workflows/demo-workflow")).toBe(true);

  await page.getByRole("button", { name: "生成执行预览" }).click();
  await expect(page.getByText("已执行：否（安全预览）")).toBeVisible();
  expect(calls.some(call => call.method === "POST" && call.path === "/workflows/demo-workflow/preview")).toBe(true);

  await page.getByRole("button", { name: "手工运行 Workflow" }).click();
  await expect(page.getByText(/任务已提交后台执行/)).toBeVisible();
  expect(calls.some(call => call.method === "POST" && call.path === "/workflows/demo-workflow/runs")).toBe(true);
  await expect(page.getByText(/run-123/)).toBeVisible();
});

test("Messages page filters records, opens message metadata and exports CSV", async ({ page }) => {
  const queries: string[] = [];
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, "");
    if (path === "/health") return route.fulfill(json({ status: "ok" }));
    if (path === "/sessions") return route.fulfill(json({ sessions: [] }));
    if (path === "/auth/me") return route.fulfill(json({ user: null }));
    if (path === "/messages/search") {
      queries.push(url.searchParams.get("q") ?? "");
      return route.fulfill(json({
        messages: [{
          id: "message-1", session_id: "session-1", role: "user", content: "release checklist ready",
          metadata: JSON.stringify({ source: "e2e", traceId: "trace-123" }),
          created_at: "2026-12-22T00:00:00.000Z", session_title: "Release Review", channel: "web", agent_id: "assistant",
        }],
        total: 1,
      }));
    }
    if (path === "/messages/export.csv") {
      return route.fulfill({
        status: 200,
        contentType: "text/csv; charset=utf-8",
        headers: { "Content-Disposition": 'attachment; filename="messages.csv"' },
        body: "role,content\nuser,release checklist ready\n",
      });
    }
    return route.fulfill(json({}));
  });

  await page.goto("/#/messages");
  await expect(page.getByRole("heading", { name: "消息记录与审计" })).toBeVisible();
  await page.getByPlaceholder("搜索消息内容").fill("release");
  await page.getByRole("button", { name: "查询" }).click();
  await expect(page.locator(".skill-list-row")).toHaveCount(1);
  expect(queries).toContain("release");

  await page.locator(".skill-list-row").first().click();
  await expect(page.getByText("Metadata")).toBeVisible();
  await expect(page.locator(".skill-editor")).toContainText("trace-123");

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出 CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("messages.csv");
});

test("Deployment page creates a production approval request and records rejection", async ({ page }) => {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const service = {
    id: "demo-service",
    name: "Demo Service",
    psaId: "PSA_DEMO",
    repositoryUrl: "https://example.test/demo.git",
    repositorySubdirectory: "",
    enabled: true,
    environments: {
      test: { pipelineId: "PIPE_TEST", branch: "develop" },
      PROD: { pipelineId: "PIPE_PROD", branch: "main" },
    },
  };
  let deploymentCreated = false;
  let deploymentStatus = "awaiting_approval";

  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, "");
    const method = request.method();
    const body = request.postDataJSON();
    calls.push({ method, path, body });

    if (path === "/health") return route.fulfill(json({ status: "ok" }));
    if (path === "/sessions") return route.fulfill(json({ sessions: [] }));
    if (path === "/auth/me") return route.fulfill(json({ user: null }));
    if (path === "/deployments/services") return route.fulfill(json({ services: [service] }));
    if (path === "/deployments/config") return route.fulfill(json({ configured: true, adapter: "columbus" }));
    if (path === "/deployments/runs" && method === "GET") {
      return route.fulfill(json({
        runs: deploymentCreated ? [{
          id: "deployment-1", service_id: service.id, source_type: "bug", source_id: "BUG-123",
          environment: "PROD", branch: "main", pipeline_id: "PIPE_PROD", status: deploymentStatus,
          created_at: "2026-12-22T00:00:00.000Z",
        }] : [],
      }));
    }
    if (path === "/deployments/runs" && method === "POST") {
      deploymentCreated = true;
      return route.fulfill({
        status: 201,
        ...json({ run: { id: "deployment-1", status: "awaiting_approval", request: {} }, message: "生产环境部署需要人工审批" }),
      });
    }
    if (path === "/deployments/runs/deployment-1" && method === "GET") {
      return route.fulfill(json({
        run: {
          id: "deployment-1", status: deploymentStatus, service_id: service.id, environment: "PROD",
          branch: "main", pipeline_id: "PIPE_PROD", request: {}, response: null,
        },
        events: [{ id: "event-1", type: "deployment.created", createdAt: "2026-12-22T00:00:00.000Z", payload: { status: "awaiting_approval" } }],
      }));
    }
    if (path === "/deployments/runs/deployment-1/approval" && method === "POST") {
      deploymentStatus = body.approved ? "planned" : "rejected";
      return route.fulfill(json({ ok: true, status: deploymentStatus }));
    }
    return route.fulfill(json({}));
  });

  await page.goto("/#/deployments");
  await expect(page.getByRole("heading", { name: "部署服务" })).toBeVisible();
  await page.getByLabel("Bug 编号").fill("BUG-123");
  await page.getByLabel("目标环境").selectOption("PROD");
  await page.getByRole("button", { name: "创建并触发部署" }).click();

  await expect(page.getByText("部署任务已创建：awaiting_approval")).toBeVisible();
  await expect(page.getByText("deployment-1").first()).toBeVisible();
  expect(calls.some(call => call.method === "POST" && call.path === "/deployments/runs" && (call.body as any)?.environment === "PROD")).toBe(true);

  await page.getByRole("button", { name: "拒绝" }).click();
  await expect(page.getByText("审批处理完成")).toBeVisible();
  expect(calls.some(call => call.method === "POST" && call.path === "/deployments/runs/deployment-1/approval" && (call.body as any)?.approved === false)).toBe(true);
});

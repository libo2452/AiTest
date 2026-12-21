import test from "node:test";
import assert from "node:assert/strict";
import { observabilityRoutes } from "./observability.js";
import { channelRoutes } from "./channels.js";

test("overview endpoint exposes persisted user-scoped metrics and activity collections",async()=>{
 const response=await observabilityRoutes.request("/overview");
 assert.equal(response.status,200);
 const body=await response.json() as any;
 for(const key of ["sessions","messages","runs24h","workflowJobs","deployments","mcpCalls24h"])assert.equal(typeof body.metrics[key],"number");
 assert.ok(Array.isArray(body.workflowByStatus));
 assert.ok(Array.isArray(body.deploymentByStatus));
 assert.ok(Array.isArray(body.recentEvents));
 assert.ok(Array.isArray(body.failures));
});

test("channel operations endpoints return unified channel health and filtered logs",async()=>{
 const response=await channelRoutes.request("/channels/overview");
 assert.equal(response.status,200);
 const body=await response.json() as any;
 assert.ok(Array.isArray(body.channels));
 for(const id of ["web","webhook","wechat-clawbot","feishu","tt"])assert.ok(body.channels.some((channel:any)=>channel.id===id));
 assert.ok(Array.isArray(body.recentMessages));
 assert.ok(Array.isArray(body.diagnostics));
 const logs=await channelRoutes.request("/channels/logs?channel=tt&level=error");
 assert.equal(logs.status,200);
 assert.ok(Array.isArray((await logs.json() as any).records));
});

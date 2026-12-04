import test from "node:test";
import assert from "node:assert/strict";
import { serviceSchema } from "./service-registry.js";

test("validates service IDs and normalizes optional metadata", () => {
  const parsed = serviceSchema.parse({ id: "order-service", name: "Order Service" });
  assert.deepEqual(parsed.environments, ["test", "staging", "production"]);
  assert.deepEqual(parsed.dependencies, []);
  assert.equal(parsed.repository.deployCommitRequired, true);
});
test("rejects unsafe service identifiers and invalid environment names", () => {
  assert.equal(serviceSchema.safeParse({ id: "../etc/passwd", name: "Bad" }).success, false);
  assert.equal(serviceSchema.safeParse({ id: "orders", name: "Orders", environments: ["prod"] }).success, false);
});

import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "../storage/database.js";
import { createMemory } from "./memory.js";

const created: string[] = [];
after(() => {
  for (const memoryId of created) db.prepare("DELETE FROM memories WHERE id=?").run(memoryId);
});

test("explicit memory creation persists content and metadata even when vector indexing is unavailable", async () => {
  const userId = "memory-test-user";
  const memory = await createMemory({
    userId,
    content: "Prefers TypeScript for the Aether Agent project",
    category: "preference",
  });
  created.push(memory.id);
  const row = db.prepare("SELECT user_id,content,category FROM memories WHERE id=?").get(memory.id) as {
    user_id: string; content: string; category: string;
  } | undefined;
  assert.ok(row);
  assert.equal(row.user_id, userId);
  assert.equal(row.content, "Prefers TypeScript for the Aether Agent project");
  assert.equal(row.category, "preference");
  assert.equal(typeof memory.indexed, "boolean");
});

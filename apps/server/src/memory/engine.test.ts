import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db, id, now } from "../storage/database.js";
import { getWorkingMemory, summarize, updateWorkingMemory, extractMemoryCandidates, proposeMemoryCandidates, listMemorySuggestions, approveMemorySuggestion, rejectMemorySuggestion } from "./engine.js";
const userId="memory-engine-test-user",sessionId=id();
db.prepare("INSERT INTO sessions(id,user_id,agent_id,channel,title,created_at,updated_at) VALUES(?,?,?,'test',?,?,?)").run(sessionId,userId,"assistant","Memory engine test",now(),now());
after(()=>{db.prepare("DELETE FROM sessions WHERE id=?").run(sessionId);});
test("working memory merges session-scoped state",()=>{updateWorkingMemory(userId,sessionId,{currentGoal:"test"});updateWorkingMemory(userId,sessionId,{step:"done"});const state=getWorkingMemory(userId,sessionId)?.state as Record<string,string>;assert.equal(state.currentGoal,"test");assert.equal(state.step,"done");});
test("session summary is persisted as episodic memory",async()=>{db.prepare("INSERT INTO messages(id,session_id,role,content,metadata,created_at) VALUES(?,?,?,?,?,?)").run(id(),sessionId,"user","Implement the memory engine","{}",now());db.prepare("INSERT INTO messages(id,session_id,role,content,metadata,created_at) VALUES(?,?,?,?,?,?)").run(id(),sessionId,"assistant","Memory engine is implemented","{}",now());const result=await summarize(userId,sessionId);assert.ok(result?.summary.includes("Implement the memory engine"));});

test("extracts only stable preference and project statements",()=>{
  assert.equal(extractMemoryCandidates("我主要使用 TypeScript + Node.js 开发 Aether Agent。").length,1);
  assert.equal(extractMemoryCandidates("今天帮我查一下接口报错。").length,0);
});
test("suggestions require approval before becoming long-term memories",async()=>{
  const candidates=proposeMemoryCandidates(userId,sessionId,"本项目使用 SQLite 保存消息，使用 ChromaDB 做向量检索。");
  assert.equal(candidates.length,1);
  assert.equal(listMemorySuggestions(userId).length,1);
  const saved=await approveMemorySuggestion(candidates[0]!.id,userId,"create");
  assert.ok(saved.id);
  assert.equal(listMemorySuggestions(userId).length,0);
  db.prepare("DELETE FROM memories WHERE id=? AND user_id=?").run(saved.id,userId);
});
test("similar existing memories are flagged for review instead of silently overwritten",()=>{
  const memoryId=id();
  db.prepare("INSERT INTO memories(id,user_id,content,category,created_at,updated_at) VALUES(?,?,?,?,?,?)").run(memoryId,userId,"本项目使用 SQLite 作为消息数据库", "project",now(),now());
  const candidates=proposeMemoryCandidates(userId,sessionId,"本项目使用 SQLite 作为消息存储数据库。");
  assert.equal(candidates.length,1);
  const pending=listMemorySuggestions(userId) as Array<{id:string;duplicate_memory_id:string}>;
  assert.equal(pending[0]?.duplicate_memory_id,memoryId);
  assert.equal(rejectMemorySuggestion(candidates[0]!.id,userId),true);
  db.prepare("DELETE FROM memories WHERE id=? AND user_id=?").run(memoryId,userId);
});

import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db, id, now } from "../storage/database.js";
import { getWorkingMemory, summarize, updateWorkingMemory } from "./engine.js";
const userId="memory-engine-test-user",sessionId=id();
db.prepare("INSERT INTO sessions(id,user_id,agent_id,channel,title,created_at,updated_at) VALUES(?,?,?,'test',?,?,?)").run(sessionId,userId,"assistant","Memory engine test",now(),now());
after(()=>{db.prepare("DELETE FROM sessions WHERE id=?").run(sessionId);});
test("working memory merges session-scoped state",()=>{updateWorkingMemory(userId,sessionId,{currentGoal:"test"});updateWorkingMemory(userId,sessionId,{step:"done"});const state=getWorkingMemory(userId,sessionId)?.state as Record<string,string>;assert.equal(state.currentGoal,"test");assert.equal(state.step,"done");});
test("session summary is persisted as episodic memory",async()=>{db.prepare("INSERT INTO messages(id,session_id,role,content,metadata,created_at) VALUES(?,?,?,?,?,?)").run(id(),sessionId,"user","Implement the memory engine","{}",now());db.prepare("INSERT INTO messages(id,session_id,role,content,metadata,created_at) VALUES(?,?,?,?,?,?)").run(id(),sessionId,"assistant","Memory engine is implemented","{}",now());const result=await summarize(userId,sessionId);assert.ok(result?.summary.includes("Implement the memory engine"));});

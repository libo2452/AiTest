import test from "node:test";
import assert from "node:assert/strict";
import { ModelRegistry } from "./models.js";
import { db } from "../storage/database.js";
process.env.SESSION_SECRET="test-session-secret-for-model-registry-encryption";
test("stores model API keys encrypted and returns only safe metadata",()=>{const registry=new ModelRegistry();const id="registry-test-model";registry.save({id,name:"Registry Test",baseUrl:"https://example.com/v1",model:"chat-test",apiKey:"secret-test-key"});const row=db.prepare("SELECT definition FROM model_configs WHERE id=?").get(id) as {definition:string};assert.equal(row.definition.includes("secret-test-key"),false);assert.equal(registry.get(id)?.apiKey,"secret-test-key");assert.equal(registry.list().find(x=>x.id===id)?.apiKeyConfigured,true);db.prepare("DELETE FROM model_configs WHERE id=?").run(id);});
test("requires a key for new models and retains a key on update",()=>{const registry=new ModelRegistry();const id="registry-update-test";assert.throws(()=>registry.save({id,name:"Missing Key",baseUrl:"https://example.com/v1",model:"chat"}));registry.save({id,name:"Before",baseUrl:"https://example.com/v1",model:"chat",apiKey:"key"});registry.save({id,name:"After",baseUrl:"https://example.com/v1",model:"chat-v2"});assert.equal(registry.get(id)?.apiKey,"key");db.prepare("DELETE FROM model_configs WHERE id=?").run(id);});

test("stores local Codex models without API keys", () => {
  const registry = new ModelRegistry();
  const id = "registry-local-codex";
  registry.save({ id, name: "Local Codex", providerType: "codex", codexCommand: "/usr/local/bin/codex" });
  const row = db.prepare("SELECT definition FROM model_configs WHERE id=?").get(id) as { definition: string };
  assert.equal(row.definition.includes("encryptedApiKey"), false);
  assert.equal(registry.get(id)?.providerType, "codex");
  assert.equal(registry.get(id)?.apiKey, "");
  assert.equal(registry.list().find(x => x.id === id)?.apiKeyConfigured, false);
  assert.equal(registry.list().find(x => x.id === id)?.codexCommand, "/usr/local/bin/codex");
  db.prepare("DELETE FROM model_configs WHERE id=?").run(id);
});

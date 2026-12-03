import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,rm,readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SkillLoader } from "./skill-loader.js";
test("creates and loads a Skill with validated frontmatter and capability grants",async()=>{
 const root=await mkdtemp(join(tmpdir(),"aether-skills-"));
 try {
  const loader=new SkillLoader(root);
  const skill=await loader.save("demo/example","---\nname: example\ndescription: A test skill\ncapabilities:\n  - log.search\n---\n# Example\n");
  assert.equal(skill.name,"example");
  assert.deepEqual(skill.capabilities,["log.search"]);
  assert.deepEqual((await loader.listDetailed())[0]?.capabilities,["log.search"]);
  assert.deepEqual(await loader.list(),["demo/example"]);
  assert.match(await readFile(skill.path,"utf8"),/# Example/);
  await assert.rejects(()=>loader.save("../escape","---\nname: x\ndescription: y\n---\n"),/Invalid skill id/);
 } finally { await rm(root,{recursive:true,force:true}); }
});

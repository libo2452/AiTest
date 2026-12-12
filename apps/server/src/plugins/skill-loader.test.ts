import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,rm,readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync,strToU8 } from "fflate";
import { SkillLoader } from "./skill-loader.js";
test("creates and loads a Skill with validated frontmatter and capability grants",async()=>{
 const root=await mkdtemp(join(tmpdir(),"aether-skills-"));
 try {const loader=new SkillLoader(root);const skill=await loader.save("demo/example","---\nname: example\ndescription: A test skill\ncapabilities:\n  - log.search\n---\n# Example\n");assert.equal(skill.name,"example");assert.deepEqual(skill.capabilities,["log.search"]);assert.deepEqual((await loader.listDetailed())[0]?.capabilities,["log.search"]);assert.deepEqual(await loader.list(),["demo/example"]);assert.match(await readFile(skill.path,"utf8"),/# Example/);await assert.rejects(()=>loader.save("../escape","---\nname: x\ndescription: y\n---\n"),/Invalid skill id/);} finally {await rm(root,{recursive:true,force:true});}
});
test("imports nested Skill directories from ZIP and skips existing Skills by default",async()=>{
 const root=await mkdtemp(join(tmpdir(),"aether-skills-"));
 try {const loader=new SkillLoader(root);const zip=zipSync({"skills/team/oncall/SKILL.md":strToU8("---\nname: oncall\ndescription: On-call guide\n---\n# On call"),"skills/team/oncall/references/runbook.md":strToU8("runbook"),"skills/java/review/SKILL.md":strToU8("---\nname: review\ndescription: Review guide\n---\n# Review")});const first=await loader.importZip(zip);assert.deepEqual(first.created.sort(),["java/review","team/oncall"]);assert.equal(first.files,3);assert.equal(await readFile(join(root,"team/oncall/references/runbook.md"),"utf8"),"runbook");const second=await loader.importZip(zip);assert.deepEqual(second.skipped.sort(),["java/review","team/oncall"]);assert.equal(second.files,0);}finally{await rm(root,{recursive:true,force:true});}
});
test("rejects ZIP traversal and invalid Skill frontmatter without writing",async()=>{
 const root=await mkdtemp(join(tmpdir(),"aether-skills-"));
 try {const loader=new SkillLoader(root);const traversal=zipSync({"../escape/SKILL.md":strToU8("---\nname: x\ndescription: y\n---\n")});await assert.rejects(()=>loader.importZip(traversal),/unsafe path/);const invalid=zipSync({"bad/SKILL.md":strToU8("# no frontmatter")});await assert.rejects(()=>loader.importZip(invalid),/frontmatter/);assert.deepEqual(await loader.list(),[]);}finally{await rm(root,{recursive:true,force:true});}
});

test("lists and edits individual text assets while rejecting traversal",async()=>{
 const root=await mkdtemp(join(tmpdir(),"aether-skill-assets-"));
 try{
  const loader=new SkillLoader(root);
  await loader.save("team/oncall","---\nname: oncall\ndescription: On call\n---\n# On call\n");
  await loader.writeAsset("team/oncall","references/runbook.md","# Runbook\n");
  const files=await loader.listFiles("team/oncall");
  assert.deepEqual(files.map(x=>x.path),["references/runbook.md","SKILL.md"]);
  assert.equal((await loader.readAsset("team/oncall","references/runbook.md")).content,"# Runbook\n");
  await loader.writeAsset("team/oncall","references/runbook.md","# Updated\n");
  assert.equal((await loader.readAsset("team/oncall","references/runbook.md")).content,"# Updated\n");
  await assert.rejects(()=>loader.readAsset("team/oncall","../outside.txt"),/Invalid Skill file path/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test("imports a SkillHub package with SKILL.md at the ZIP root into its slug directory",async()=>{
 const root=await mkdtemp(join(tmpdir(),"aether-skillhub-"));
 try{
  const loader=new SkillLoader(root);
  const zip=zipSync({"SKILL.md":strToU8("---\nname: market-skill\ndescription: Downloaded from SkillHub\n---\n# Market skill"),"references/guide.md":strToU8("guide")});
  const result=await loader.importZip(zip,"skip","market-skill");
  assert.deepEqual(result.created,["market-skill"]);
  assert.equal((await loader.load("market-skill")).name,"market-skill");
  assert.equal((await loader.readAsset("market-skill","references/guide.md")).content,"guide");
 }finally{await rm(root,{recursive:true,force:true});}
});

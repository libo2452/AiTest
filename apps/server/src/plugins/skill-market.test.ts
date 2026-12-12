import test from "node:test";
import assert from "node:assert/strict";
import { SkillHubClient } from "./skill-market.js";

test("searches SkillHub and normalizes marketplace results",async()=>{
 let requested="";
 const fetcher=(async(input:RequestInfo|URL)=>{requested=String(input);return new Response(JSON.stringify({code:0,data:{total:1,skills:[{slug:"code-review",name:"Code Review",description_zh:"Review code",version:"1.2.0",downloads:42,source:"community"}]}}),{status:200});}) as typeof fetch;
 const result=await new SkillHubClient(fetcher).search({keyword:"code review",page:1,pageSize:10});
 assert.equal(result.total,1);
 assert.equal(result.skills[0]?.slug,"code-review");
 assert.equal(result.skills[0]?.description,"Review code");
 assert.match(requested,/keyword=code\+review/);
 assert.match(result.skills[0]?.homepage??"",/skillhub\.cn\/skills\/code-review/);
});

test("rejects invalid SkillHub slugs before making a request",async()=>{
 let called=false;
 const fetcher=(async()=>{called=true;return new Response("{}");}) as typeof fetch;
 await assert.rejects(()=>new SkillHubClient(fetcher).download("../escape"),/Invalid SkillHub slug/);
 assert.equal(called,false);
});

test("downloads a ZIP and rejects redirects to untrusted hosts",async()=>{
 const bytes=new Uint8Array([80,75,3,4]);
 const fetcher=(async()=>new Response(bytes,{status:200,headers:{"content-length":String(bytes.length)}})) as typeof fetch;
 assert.deepEqual([...await new SkillHubClient(fetcher).download("demo-skill")],[80,75,3,4]);
 const redirect=(async()=>new Response(null,{status:302,headers:{location:"http://127.0.0.1/private"}})) as typeof fetch;
 await assert.rejects(()=>new SkillHubClient(redirect).download("demo-skill"),/untrusted host/);
});

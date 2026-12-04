import {Hono} from "hono";
import {fileURLToPath} from "node:url";
import {SkillLoader} from "../plugins/skill-loader.js";
const loader=new SkillLoader(fileURLToPath(new URL("../../../../skills/",import.meta.url)));
export const skillRoutes=new Hono();
skillRoutes.get("/skills",async c=>{try{return c.json({skills:await loader.listDetailed()});}catch(e){return c.json({error:e instanceof Error?e.message:"Skill listing failed"},500);}});
skillRoutes.get("/skills/export/codex",async c=>{try{const files:Record<string,string>={};for(const id of await loader.list())files[`.agents/skills/${id}/SKILL.md`]=(await loader.load(id)).content;return c.json({format:"codex-project-skills",files,skills:Object.keys(files)});}catch(e){return c.json({error:e instanceof Error?e.message:"Skill export failed"},500);}});
skillRoutes.post("/skills/import",async c=>{try{const form=await c.req.formData();const file=form.get("file");const conflict=form.get("conflict")==="overwrite"?"overwrite":"skip";if(!(file instanceof File))return c.json({error:"ZIP file is required"},400);if(!file.name.toLowerCase().endsWith(".zip"))return c.json({error:"Only .zip archives are supported"},400);const result=await loader.importZip(new Uint8Array(await file.arrayBuffer()),conflict);return c.json({result},201);}catch(e){return c.json({error:e instanceof Error?e.message:"Skill ZIP import failed"},400);}});
skillRoutes.get("/skills/:id{.+}",async c=>{try{return c.json({skill:await loader.load(c.req.param("id"))});}catch(e){return c.json({error:e instanceof Error?e.message:"Skill not found"},404);}});
skillRoutes.post("/skills",async c=>{const body=await c.req.json().catch(()=>({})) as {id?:string;content?:string};if(!body.id||typeof body.content!=="string")return c.json({error:"id and content are required"},400);try{return c.json({skill:await loader.save(body.id,body.content)},201);}catch(e){return c.json({error:e instanceof Error?e.message:"Skill create failed"},400);}});
skillRoutes.put("/skills/:id{.+}",async c=>{const body=await c.req.json().catch(()=>({})) as {content?:string};if(typeof body.content!=="string")return c.json({error:"content is required"},400);try{return c.json({skill:await loader.save(c.req.param("id"),body.content)});}catch(e){return c.json({error:e instanceof Error?e.message:"Skill update failed"},400);}});

skillRoutes.delete("/skills/:id{.+}",async c=>{try{await loader.delete(c.req.param("id"));return c.json({ok:true});}catch(e){return c.json({error:e instanceof Error?e.message:"Skill delete failed"},404);}});

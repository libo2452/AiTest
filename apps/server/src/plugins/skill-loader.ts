import { mkdir,readdir,readFile,writeFile } from "node:fs/promises";
import { join,resolve,sep } from "node:path";
import { parse } from "yaml";
export interface SkillDocument{id:string;path:string;content:string;name?:string;description?:string;capabilities?:string[];}
function validateId(id:string){if(!/^[a-z0-9][a-z0-9-_/]*$/i.test(id)||id.split("/").includes(".."))throw new Error("Invalid skill id");return id;}
function parseMetadata(content:string){const match=content.match(/^---\\s*\\n([\\s\\S]*?)\\n---\\s*(?:\\n|$)/);if(!match)throw new Error("SKILL.md must start with YAML frontmatter");const data=parse(match[1]) as Record<string,unknown>;if(typeof data?.name!=="string"||typeof data?.description!=="string")throw new Error("Skill frontmatter requires name and description");const capabilities=Array.isArray(data.capabilities)?data.capabilities.filter((value):value is string=>typeof value==="string"):[];if(Array.isArray(data.capabilities)&&capabilities.length!==data.capabilities.length)throw new Error("Skill capabilities must be strings");return{name:data.name,description:data.description,capabilities};}
export class SkillLoader{
 constructor(private root:string){}
 async load(id:string):Promise<SkillDocument>{validateId(id);const path=resolve(this.root,id,"SKILL.md");if(!path.startsWith(resolve(this.root)+sep))throw new Error("Invalid skill path");const content=await readFile(path,"utf8");return{id,path,content,...parseMetadata(content)};}
 async list():Promise<string[]>{return(await this.listDetailed()).map(x=>x.id);}
 async listDetailed():Promise<Array<Pick<SkillDocument,"id"|"name"|"description"|"capabilities">>>{
  const found:Array<Pick<SkillDocument,"id"|"name"|"description"|"capabilities">>=[];
  const walk=async(dir:string,prefix=""):Promise<void>=>{for(const entry of await readdir(dir,{withFileTypes:true})){if(entry.isDirectory())await walk(join(dir,entry.name),prefix?prefix+"/"+entry.name:entry.name);else if(entry.name==="SKILL.md"){const content=await readFile(join(dir,entry.name),"utf8");found.push({id:prefix,...parseMetadata(content)});}}};
  await walk(this.root);return found.sort((a,b)=>a.id.localeCompare(b.id));
 }
 async save(id:string,content:string):Promise<SkillDocument>{validateId(id);if(content.length>100_000)throw new Error("Skill content exceeds 100 KB");parseMetadata(content);const path=resolve(this.root,id,"SKILL.md");if(!path.startsWith(resolve(this.root)+sep))throw new Error("Invalid skill path");await mkdir(resolve(this.root,id),{recursive:true});await writeFile(path,content,"utf8");return this.load(id);}
}

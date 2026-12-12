import { mkdir,readdir,readFile,writeFile,rm,stat } from "node:fs/promises";
import { join,resolve,sep,dirname,relative,extname } from "node:path";
import { parse } from "yaml";
import { unzipSync } from "fflate";
export interface SkillDocument{id:string;path:string;content:string;name?:string;description?:string;capabilities?:string[];}
export interface SkillImportResult{created:string[];updated:string[];skipped:string[];files:number;}
function validateZipDirectory(data:Uint8Array){
 const view=new DataView(data.buffer,data.byteOffset,data.byteLength);let eocd=-1;
 for(let i=data.byteLength-22;i>=Math.max(0,data.byteLength-65_557);i--){if(view.getUint32(i,true)===0x06054b50){eocd=i;break;}}
 if(eocd<0)throw new Error("Invalid ZIP: end of central directory not found");
 const count=view.getUint16(eocd+10,true),size=view.getUint32(eocd+12,true),offset=view.getUint32(eocd+16,true);
 if(count>500||offset+size>eocd)throw new Error("Invalid ZIP directory or too many entries");
 let cursor=offset,total=0;
 for(let i=0;i<count;i++){
  if(cursor+46>data.byteLength||view.getUint32(cursor,true)!==0x02014b50)throw new Error("Invalid ZIP central directory");
  const flags=view.getUint16(cursor+8,true),method=view.getUint16(cursor+10,true),compressed=view.getUint32(cursor+20,true),expanded=view.getUint32(cursor+24,true),nameLength=view.getUint16(cursor+28,true),extraLength=view.getUint16(cursor+30,true),commentLength=view.getUint16(cursor+32,true),external=view.getUint32(cursor+38,true);
  if((flags&1)!==0||![0,8].includes(method)||compressed===0xffffffff||expanded===0xffffffff)throw new Error("Encrypted, unsupported or ZIP64 entries are not accepted");
  if(expanded>1024*1024)throw new Error("A ZIP entry exceeds the 1 MB limit");
  total+=expanded;if(total>20*1024*1024)throw new Error("ZIP expanded size exceeds the 20 MB limit");
  const unixMode=external>>>16;if((unixMode&0o170000)===0o120000)throw new Error("ZIP symlinks are not accepted");
  cursor+=46+nameLength+extraLength+commentLength;
 }
 if(cursor>offset+size)throw new Error("Invalid ZIP central directory bounds");
}
function validateId(id:string){if(!/^[a-z0-9][a-z0-9-_/]*$/i.test(id)||id.split("/").includes(".."))throw new Error("Invalid skill id");return id;}
function parseMetadata(content:string){
 const lines=content.split("\n").map(line=>line.replace(/\r$/,""));
 if(lines[0]?.trim()!=="---")throw new Error("SKILL.md must start with YAML frontmatter");
 const end=lines.indexOf("---",1);if(end<0)throw new Error("SKILL.md frontmatter is not closed");
 const data=parse(lines.slice(1,end).join("\n")) as Record<string,unknown>;
 if(typeof data?.name!=="string"||typeof data?.description!=="string")throw new Error("Skill frontmatter requires name and description");
 const capabilities=Array.isArray(data.capabilities)?data.capabilities.filter((value):value is string=>typeof value==="string"):[];
 if(Array.isArray(data.capabilities)&&capabilities.length!==data.capabilities.length)throw new Error("Skill capabilities must be strings");
 return{name:data.name,description:data.description,capabilities};
}
export class SkillLoader{
 constructor(private root:string){}
 async load(id:string):Promise<SkillDocument>{validateId(id);const path=resolve(this.root,id,"SKILL.md");if(!path.startsWith(resolve(this.root)+sep))throw new Error("Invalid skill path");const content=await readFile(path,"utf8");return{id,path,content,...parseMetadata(content)};}
 async list():Promise<string[]>{return(await this.listDetailed()).map(x=>x.id);}
 async listDetailed():Promise<Array<Pick<SkillDocument,"id"|"name"|"description"|"capabilities">>>{
  const found:Array<Pick<SkillDocument,"id"|"name"|"description"|"capabilities">>=[];
  const walk=async(dir:string,prefix=""):Promise<void>=>{for(const entry of await readdir(dir,{withFileTypes:true})){if(entry.isDirectory())await walk(join(dir,entry.name),prefix?prefix+"/"+entry.name:entry.name);else if(entry.name==="SKILL.md"){const content=await readFile(join(dir,entry.name),"utf8");found.push({id:prefix,...parseMetadata(content)});}}};
  await walk(this.root);return found.sort((a,b)=>a.id.localeCompare(b.id));
 }

 async listFiles(id:string):Promise<Array<{id:string;path:string;size:number;editable:boolean}>>{validateId(id);const root=resolve(this.root,id);if(!root.startsWith(resolve(this.root)+sep))throw new Error("Invalid skill path");const allowed=new Set([".md",".mdx",".txt",".json",".yaml",".yml",".toml",".xml",".html",".htm",".csv",".tsv",".log",".sh",".py",".js",".ts",".tsx",".jsx",".java",".sql",".properties",".ini",".conf",".css",".scss",".svg",".graphql",".proto",".env"]);const result:Array<{id:string;path:string;size:number;editable:boolean}>=[];const walk=async(dir:string):Promise<void>=>{for(const entry of await readdir(dir,{withFileTypes:true})){const full=join(dir,entry.name);if(entry.isSymbolicLink())continue;if(entry.isDirectory())await walk(full);else if(entry.isFile()){const info=await stat(full),path=relative(root,full).split(sep).join("/");result.push({id,path,size:info.size,editable:allowed.has(extname(path).toLowerCase())&&info.size<=1024*1024});}}};await walk(root);return result.sort((a,b)=>a.path.localeCompare(b.path));}
 async readAsset(id:string,filePath:string):Promise<{path:string;content:string}>{validateId(id);const root=resolve(this.root,id),path=filePath.replaceAll(String.fromCharCode(92),"/");if(!path||path.startsWith("/")||path.split("/").some(p=>!p||p==="."||p===".."))throw new Error("Invalid Skill file path");const target=resolve(root,path);if(!target.startsWith(root+sep))throw new Error("Invalid Skill file path");const info=await stat(target),allowed=[".md",".mdx",".txt",".json",".yaml",".yml",".toml",".xml",".html",".htm",".csv",".tsv",".log",".sh",".py",".js",".ts",".tsx",".jsx",".java",".sql",".properties",".ini",".conf",".css",".scss",".svg",".graphql",".proto",".env"];if(!info.isFile()||info.size>1024*1024||!allowed.includes(extname(path).toLowerCase()))throw new Error("File is binary, unsupported or larger than 1 MB");return{path,content:await readFile(target,"utf8")};}
 async writeAsset(id:string,filePath:string,content:string):Promise<void>{validateId(id);const root=resolve(this.root,id),path=filePath.replaceAll(String.fromCharCode(92),"/");if(!path||path.startsWith("/")||path.split("/").some(p=>!p||p==="."||p===".."))throw new Error("Invalid Skill file path");const target=resolve(root,path),allowed=[".md",".mdx",".txt",".json",".yaml",".yml",".toml",".xml",".html",".htm",".csv",".tsv",".log",".sh",".py",".js",".ts",".tsx",".jsx",".java",".sql",".properties",".ini",".conf",".css",".scss",".svg",".graphql",".proto",".env"];if(!target.startsWith(root+sep)||content.length>1024*1024||!allowed.includes(extname(path).toLowerCase()))throw new Error("Invalid path, unsupported file or file exceeds 1 MB");if(path==="SKILL.md")parseMetadata(content);await mkdir(dirname(target),{recursive:true});await writeFile(target,content,"utf8");}
 async delete(id:string):Promise<void>{validateId(id);const path=resolve(this.root,id);if(!path.startsWith(resolve(this.root)+sep))throw new Error("Invalid skill path");await rm(path,{recursive:true,force:false});}
 async save(id:string,content:string):Promise<SkillDocument>{validateId(id);if(content.length>100_000)throw new Error("Skill content exceeds 100 KB");parseMetadata(content);const path=resolve(this.root,id,"SKILL.md");if(!path.startsWith(resolve(this.root)+sep))throw new Error("Invalid skill path");await mkdir(resolve(this.root,id),{recursive:true});await writeFile(path,content,"utf8");return this.load(id);}
 async importZip(data:Uint8Array,conflict:"skip"|"overwrite"="skip",rootSkillId?:string):Promise<SkillImportResult>{
  if(data.byteLength===0||data.byteLength>5*1024*1024)throw new Error("ZIP must be between 1 byte and 5 MB");
  validateZipDirectory(data);const archive=unzipSync(data);const names=Object.keys(archive);if(names.length>500)throw new Error("ZIP contains more than 500 entries");
  const files=new Map<string,Uint8Array>();let total=0;
  for(const raw of names){if(raw.endsWith("/"))continue;const name=raw.replace(/\\/g,"/");if(name.startsWith("/")||name.includes("\0")||name.split("/").some(p=>p===".."||p==="."))throw new Error("ZIP contains an unsafe path");if(name.split("/").includes("__MACOSX")||name.endsWith("/.DS_Store")||name===".DS_Store")continue;const bytes=archive[raw]!;total+=bytes.byteLength;if(bytes.byteLength>1024*1024||total>20*1024*1024)throw new Error("ZIP expanded size exceeds the 20 MB limit");files.set(name,bytes);}
  const skillDirs=new Set<string>();
  for(const name of files.keys())if(name.endsWith("/SKILL.md")||name==="SKILL.md")skillDirs.add(dirname(name)==="."?"":dirname(name));
  if(skillDirs.size===0)throw new Error("ZIP must contain at least one <skill-directory>/SKILL.md");
  const normalized=new Map<string,string>();
  for(const dir of skillDirs){const parts=dir.split("/").filter(Boolean);if(parts[0]==="skills")parts.shift();const id=dir===""?validateId(rootSkillId??""):validateId(parts.join("/"));if(!id)throw new Error("A root-level SKILL.md requires an explicit Skill id");normalized.set(dir,id);}
  const importFiles:Array<{path:string;bytes:Uint8Array;id:string}>=[];
  for(const [name,bytes] of files){let matched:string|undefined;for(const dir of skillDirs){const prefix=dir?dir+"/":"";if(name.startsWith(prefix)&&name!==dir+"/"&&(!matched||dir.length>matched.length))matched=dir;}
   if(matched===undefined)throw new Error("ZIP contains files outside Skill directories");
   const id=normalized.get(matched)!;const relative=matched?name.slice(matched.length+1):name;if(!relative||relative.startsWith("/")||relative.split("/").some(p=>!p||p===".."||p==="."))throw new Error("ZIP contains an unsafe Skill file path");
   if(relative==="SKILL.md"){const content=new TextDecoder("utf-8",{fatal:true}).decode(bytes);if(content.length>100_000)throw new Error("SKILL.md exceeds 100 KB");parseMetadata(content);}
   importFiles.push({path:join(id,relative),bytes,id});
  }
  const ids=[...new Set(normalized.values())];const existing=new Set(await this.list());const created=ids.filter(id=>!existing.has(id));const updated=ids.filter(id=>existing.has(id)&&conflict==="overwrite");const skipped=ids.filter(id=>existing.has(id)&&conflict==="skip");const allowed=new Set([...created,...updated]);
  let written=0;for(const file of importFiles){if(!allowed.has(file.id))continue;const target=resolve(this.root,file.path);if(!target.startsWith(resolve(this.root)+sep))throw new Error("Invalid Skill file path");await mkdir(dirname(target),{recursive:true});await writeFile(target,file.bytes);written++;}
  return{created,updated,skipped,files:written};
 }
}

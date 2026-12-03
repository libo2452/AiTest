import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
export interface SkillDocument { id: string; path: string; content: string; }
export class SkillLoader {
 constructor(private readonly root: string) {}
 async load(id: string): Promise<SkillDocument> {
  if (!/^[a-z0-9][a-z0-9-_/]*$/i.test(id) || id.split("/").includes("..")) throw new Error("Invalid skill id");
  const path = join(this.root, id, "SKILL.md");
  return { id, path, content: await readFile(path, "utf8") };
 }
 async list(): Promise<string[]> {
  const found: string[] = [];
  const walk = async (directory: string, prefix = ""): Promise<void> => {
   for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) await walk(join(directory, entry.name), prefix ? prefix + "/" + entry.name : entry.name);
    else if (entry.name === "SKILL.md") found.push(prefix);
   }
  };
  await walk(this.root); return found.sort();
 }
}

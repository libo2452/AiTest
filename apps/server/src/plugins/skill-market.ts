export interface SkillHubSkill {
 slug: string;
 name: string;
 description: string;
 category?: string;
 tags?: string[];
 version?: string;
 source?: string;
 downloads?: number;
 stars?: number;
 installs?: number;
 ownerName?: string;
 labels?: Record<string, unknown> | string[];
 homepage?: string;
}
export interface SkillHubSearchResult { total: number; skills: SkillHubSkill[]; page: number; pageSize: number; }
type FetchLike = typeof fetch;
const API_BASE = "https://api.skillhub.cn";
const SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function text(value: unknown, fallback = ""): string { return typeof value === "string" ? value : fallback; }
function number(value: unknown): number | undefined { return typeof value === "number" && Number.isFinite(value) ? value : undefined; }
function normalizeSkill(value: unknown): SkillHubSkill {
 const item = record(value);
 const slug = text(item.slug);
 if (!SLUG_PATTERN.test(slug)) throw new Error("SkillHub returned an invalid skill slug");
 const labels = item.labels;
 return {
  slug, name: text(item.name, slug),
  description: text(item.description_zh, text(item.description)),
  category: text(item.category) || undefined,
  tags: Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === "string") : undefined,
  version: text(item.version) || undefined, source: text(item.source) || undefined,
  downloads: number(item.downloads), stars: number(item.stars), installs: number(item.installs),
  ownerName: text(item.ownerName) || undefined,
  labels: Array.isArray(labels) ? labels.filter((label): label is string => typeof label === "string") : record(labels),
  homepage: "https://skillhub.cn/skills/" + encodeURIComponent(slug)
 };
}
export class SkillHubClient {
 constructor(private readonly request: FetchLike = fetch) {}
 private async json(path: string): Promise<Record<string, unknown>> {
  const response = await this.request(API_BASE + path, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error("SkillHub request failed (" + response.status + ")");
  const payload = record(await response.json());
  if (payload.code !== 0) throw new Error(text(payload.message, "SkillHub returned an error"));
  return record(payload.data);
 }
 async search(input: { keyword?: string; category?: string; sortBy?: string; page?: number; pageSize?: number }): Promise<SkillHubSearchResult> {
  const params = new URLSearchParams();
  if (input.keyword?.trim()) params.set("keyword", input.keyword.trim().slice(0, 120));
  if (input.category) params.set("category", input.category.slice(0, 80));
  params.set("sortBy", input.sortBy ?? (input.keyword?.trim() ? "score" : "downloads"));
  params.set("order", "desc");
  params.set("page", String(Math.max(1, Math.floor(input.page ?? 1))));
  params.set("pageSize", String(Math.min(50, Math.max(1, Math.floor(input.pageSize ?? 20)))));
  const data = await this.json("/api/skills?" + params.toString());
  const skills = Array.isArray(data.skills) ? data.skills.map(normalizeSkill) : [];
  return { total: number(data.total) ?? skills.length, skills, page: Math.max(1, Math.floor(input.page ?? 1)), pageSize: Math.min(50, Math.max(1, Math.floor(input.pageSize ?? 20))) };
 }
 async detail(slug: string): Promise<SkillHubSkill & { detail: Record<string, unknown> }> {
  if (!SLUG_PATTERN.test(slug)) throw new Error("Invalid SkillHub slug");
  const data = await this.json("/api/v1/skills/" + encodeURIComponent(slug));
  const item = record(data.skill ?? data);
  const normalized = normalizeSkill({ ...item, slug: item.slug ?? slug });
  return { ...normalized, detail: item };
 }
 async download(slug: string, version?: string): Promise<Uint8Array> {
  if (!SLUG_PATTERN.test(slug)) throw new Error("Invalid SkillHub slug");
  const params = new URLSearchParams({ slug });
  if (version) params.set("version", version.slice(0, 64));
  let url = API_BASE + "/api/v1/download?" + params.toString();
  for (let attempt = 0; attempt < 4; attempt++) {
   const response = await this.request(url, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
   if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get("location");
    if (!location) throw new Error("SkillHub download redirect is missing a location");
    const target = new URL(location, url);
    if (target.protocol !== "https:" || !(target.hostname === "api.skillhub.cn" || target.hostname === "skillhub.cn" || target.hostname.endsWith(".skillhub.cn") || target.hostname.endsWith(".myqcloud.com"))) throw new Error("SkillHub download redirected to an untrusted host");
    url = target.toString();
    continue;
   }
   if (!response.ok) throw new Error("SkillHub download failed (" + response.status + ")");
   const limit = 5 * 1024 * 1024;
   const declared = Number(response.headers.get("content-length") ?? 0);
   if (declared > limit) throw new Error("Skill package exceeds the 5 MB download limit");
   const reader = response.body?.getReader();
   if (!reader) throw new Error("SkillHub returned an empty download");
   const chunks: Uint8Array[] = [];
   let total = 0;
   while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > limit) { await reader.cancel(); throw new Error("Skill package exceeds the 5 MB download limit"); }
    chunks.push(part.value);
   }
   if (total === 0) throw new Error("SkillHub returned an empty download");
   const bytes = new Uint8Array(total);
   let offset = 0;
   for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
   return bytes;
  }
  throw new Error("SkillHub download redirected too many times");
 }
}

import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatRequest, ChatResponse, ModelProvider } from "../core/types.js";

export class CodexModelProvider implements ModelProvider {
  constructor(private readonly command = process.env.CODEX_CLI_PATH ?? "codex", private readonly model?: string) {}
  async chat(request: ChatRequest): Promise<ChatResponse> {
    const prompt = request.messages.map(message => message.role.toUpperCase() + ": " + (message.content ?? "")).join("\n\n");
    if (!prompt.trim()) throw new Error("Codex prompt is empty");
    const cwd = await mkdtemp(join(tmpdir(), "aether-codex-model-"));
    try {
      return await new Promise<ChatResponse>((resolve, reject) => {
        const args = ["exec", "--json", "--sandbox", "read-only", "--skip-git-repo-check", "--cd", cwd];
        if (this.model) args.push("--model", this.model);
        args.push("-");
        const child = spawn(this.command, args, { cwd, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
        let stdout = "", stderr = "";
        child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
        child.stdout.on("data", chunk => stdout += chunk);
        child.stderr.on("data", chunk => stderr += chunk);
        child.on("error", error => reject(new Error(error.message.includes("ENOENT") ? "Codex CLI 未找到，请安装 Codex 或配置 CLI 路径。" : error.message)));
        child.on("close", code => {
          if (code !== 0) {
            const hint = /not logged in|login required|unauthorized|authentication/i.test(stderr) ? "请使用运行 Aether Server 的同一系统用户执行 codex login。" : "";
            reject(new Error("Codex 执行失败（exit " + code + "）。" + hint + stderr.slice(-1200))); return;
          }
          const messages: string[] = [];
          for (const line of stdout.split("\n")) {
            try { const event = JSON.parse(line) as { item?: { type?: string; text?: string } }; if (event.item?.type === "agent_message" && event.item.text) messages.push(event.item.text); } catch {}
          }
          const content = messages.at(-1) ?? stdout.trim();
          if (!content) { reject(new Error("Codex CLI 未返回文本结果")); return; }
          resolve({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] });
        });
        child.stdin.end("Answer the following conversation. Do not modify files or perform external side effects.\n\n" + prompt);
      });
    } finally { await rm(cwd, { recursive: true, force: true }); }
  }
  async stream(request: ChatRequest, _signal: AbortSignal, onDelta: (content: string) => void): Promise<ChatResponse> {
    const response = await this.chat(request), content = response.choices[0]?.message.content ?? "";
    if (content) onDelta(content);
    return response;
  }
}

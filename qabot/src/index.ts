import { config } from "./config.ts";
import { openDatabase } from "./data/db.ts";
import { SessionManager } from "./data/session-manager.ts";
import { KnowledgeBase } from "./services/knowledge.ts";
import { HotReloadManager } from "./services/hotreload.ts";
import { OpenCodeClient } from "./services/opencode.ts";
import { QABot } from "./core/qabot.ts";
import { buildServer } from "./web/server.ts";

async function main(): Promise<void> {
  const db = openDatabase(config.dbPath);
  const sessions = new SessionManager(db);
  const knowledge = new KnowledgeBase(config.knowledgeDir);
  const hotreload = new HotReloadManager(config.pluginDir);
  const opencode = new OpenCodeClient({
    baseUrl: config.opencode.baseUrl,
    username: config.opencode.username,
    password: config.opencode.password,
    directory: config.opencode.directory,
    timeoutMs: config.opencode.timeoutMs,
  });
  const bot = new QABot(sessions, knowledge, opencode);

  hotreload.start();
  knowledge.reload();

  const app = await buildServer(bot, hotreload, knowledge, config);
  const shutdown = async () => {
    hotreload.stop();
    await app.close();
    db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await app.listen({ host: config.host, port: config.port });
  const oc = await opencode.health();
  app.log.info(`QABot Web UI: http://127.0.0.1:${config.port}`);
  app.log.info(
    oc.healthy
      ? `OpenCode Server: ${config.opencode.baseUrl} (${oc.version ?? "ok"})`
      : `OpenCode Server unreachable: ${config.opencode.baseUrl} (${oc.error ?? "unknown"})`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

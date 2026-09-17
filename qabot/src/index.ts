import { config } from "./config.ts";
import { openDatabase } from "./data/db.ts";
import { SessionManager } from "./data/session-manager.ts";
import { KnowledgeBase } from "./services/knowledge.ts";
import { CodegenService } from "./services/codegen.ts";
import { HotReloadManager } from "./services/hotreload.ts";
import { LlmClient } from "./services/llm.ts";
import { QABot } from "./core/qabot.ts";
import { buildServer } from "./web/server.ts";

async function main(): Promise<void> {
  const db = openDatabase(config.dbPath);
  const sessions = new SessionManager(db);
  const knowledge = new KnowledgeBase(config.knowledgeDir);
  const codegen = new CodegenService();
  const hotreload = new HotReloadManager(config.pluginDir);
  const llm = new LlmClient(config.geminiApiKey);
  const bot = new QABot(sessions, knowledge, codegen, llm);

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
  app.log.info(`QABot Web UI: http://127.0.0.1:${config.port}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

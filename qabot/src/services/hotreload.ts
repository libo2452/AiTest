import fs from "node:fs";
import path from "node:path";

export interface PluginMeta {
  name: string;
  file: string;
  version: string;
  loadedAt: number;
}

export interface HotReloadStatus {
  watching: boolean;
  pluginDir: string;
  plugins: PluginMeta[];
  lastChange: string | null;
  lastError: string | null;
}

/**
 * Watch plugin files and reload metadata without restarting the process (chapter 24).
 */
export class HotReloadManager {
  private plugins = new Map<string, PluginMeta>();
  private watcher: fs.FSWatcher | null = null;
  private lastChange: string | null = null;
  private lastError: string | null = null;

  constructor(private readonly pluginDir: string) {}

  start(): void {
    fs.mkdirSync(this.pluginDir, { recursive: true });
    this.reloadAll();
    if (this.watcher) return;
    this.watcher = fs.watch(this.pluginDir, { persistent: false }, (_event, filename) => {
      if (!filename) return;
      const file = path.join(this.pluginDir, filename.toString());
      try {
        if (!fs.existsSync(file) || !/\.(ts|js|mjs)$/.test(file)) {
          this.plugins.delete(filename.toString());
          this.lastChange = `${filename} removed`;
          return;
        }
        this.loadFile(file);
        this.lastChange = `${filename} reloaded at ${new Date().toISOString()}`;
        this.lastError = null;
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error);
      }
    });
  }

  stop(): void {
    this.watcher?.close();
    this.watcher = null;
  }

  status(): HotReloadStatus {
    return {
      watching: Boolean(this.watcher),
      pluginDir: this.pluginDir,
      plugins: [...this.plugins.values()],
      lastChange: this.lastChange,
      lastError: this.lastError,
    };
  }

  private reloadAll(): void {
    this.plugins.clear();
    for (const name of fs.readdirSync(this.pluginDir)) {
      if (!/\.(ts|js|mjs)$/.test(name)) continue;
      this.loadFile(path.join(this.pluginDir, name));
    }
  }

  private loadFile(file: string): void {
    const text = fs.readFileSync(file, "utf8");
    const version = text.match(/version:\s*["']([^"']+)["']/)?.[1] ?? "0.0.0";
    const name = path.basename(file);
    this.plugins.set(name, {
      name,
      file,
      version,
      loadedAt: Date.now(),
    });
  }
}

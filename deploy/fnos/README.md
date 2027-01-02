# 在飞牛 fnOS 部署 Aether

本部署使用项目自带的 Docker Compose 配置。NAS 使用官方 Node.js 和 nginx 镜像运行 API 与 Web 控制台，并运行仅供内部网络访问的 ChromaDB。SQLite 和 Chroma 数据保存在 Compose 项目目录旁的 `./data` 中。

## 部署步骤

1. 在有 Node.js 24+ 和 pnpm 10+ 的电脑上，从项目根目录运行 `pnpm install` 和 `pnpm --filter @aether/web build`。然后将完整项目目录（包括生成的 `apps/web/dist/`）放到 NAS；需包含 `apps/`、`packages/`、`skills/` 和 `config/`。
2. 将 `.env.fnos.example` 复制为 `.env`，并分别为 `SESSION_SECRET` 和 `CHANNEL_CREDENTIALS_KEY` 设置不同的随机值（每项至少 32 个字符）。
3. 在 fnOS Docker 应用中导入项目根目录的 `docker-compose.yml`。确保 Compose 项目目录可写，以便创建并保留 `./data`。
4. 启动项目，然后访问 `http://<NAS-IP>:8080`。

首次启动时会拉取 Node.js 和 nginx 官方镜像。API 容器启动时从项目目录只读复制服务端源码，安装 pnpm 依赖并编译后启动；不会构建自定义 API 镜像，也不需要 Server Dockerfile。容器每次重建或重启都会重新安装依赖并编译，启动时间较长，并需要能访问 pnpm 包仓库。Web 服务直接运行 nginx 官方镜像，并从项目目录只读挂载 `apps/web/dist/` 和 nginx 配置，不需要 Web Dockerfile，也不会在 NAS 上编译前端。请确保 `apps/web/dist/` 已在 NAS 项目目录中生成。Web 服务依赖 API 容器启动；API 会等待 ChromaDB 健康检查通过后启动。

## 端口和数据

- `8080/tcp`：Web 控制台，可通过 `AETHER_PORT` 修改。
- API 的 `8787` 端口和 ChromaDB 的 `8000` 端口仅在 Compose 内部网络开放。
- `./data/aether.db`：应用数据库。
- `./data/chroma`：持久化向量索引。

请同时备份完整的 `data/` 目录和 `.env` 文件。如果丢失 `.env` 中任一加密密钥，已加密保存的模型和渠道凭据将无法读取。

## 更新

将项目源码更新到新版本后，先重新运行 `pnpm --filter @aether/web build` 并把更新后的 `apps/web/dist/` 放到 NAS 项目目录，再重新创建 Compose 项目。API 容器会在启动时安装依赖并重新编译。更新时请保留 `.env` 和 `data/`。

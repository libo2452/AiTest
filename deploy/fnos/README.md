# 在飞牛 fnOS 部署 Aether

本部署使用项目自带的 Docker Compose 配置。NAS 会构建 API 和 Web 控制台镜像，并运行仅供内部网络访问的 ChromaDB。SQLite 和 Chroma 数据保存在 Compose 项目目录旁的 `./data` 中。

## 部署步骤

1. 将完整项目目录放到 NAS，需包含 `apps/`、`packages/`、`skills/`、`config/` 以及根目录下的 Dockerfile。
2. 将 `.env.fnos.example` 复制为 `.env`，并分别为 `SESSION_SECRET` 和 `CHANNEL_CREDENTIALS_KEY` 设置不同的随机值（每项至少 32 个字符）。
3. 在 fnOS Docker 应用中导入项目根目录的 `docker-compose.yml`。确保 Compose 项目目录可写，以便创建并保留 `./data`。
4. 启动项目，然后访问 `http://<NAS-IP>:8080`。

首次启动时会构建两个应用镜像，可能需要几分钟。Web 服务依赖 API 容器启动；API 会等待 ChromaDB 健康检查通过后启动。

## 端口和数据

- `8080/tcp`：Web 控制台，可通过 `AETHER_PORT` 修改。
- API 的 `8787` 端口和 ChromaDB 的 `8000` 端口仅在 Compose 内部网络开放。
- `./data/aether.db`：应用数据库。
- `./data/chroma`：持久化向量索引。

请同时备份完整的 `data/` 目录和 `.env` 文件。如果丢失 `.env` 中任一加密密钥，已加密保存的模型和渠道凭据将无法读取。

## 更新

将项目源码更新到新版本后，重新构建并创建 Compose 项目。更新时请保留 `.env` 和 `data/`。

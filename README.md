<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/a0ce49ee-754e-4bf6-9736-ae376dc622dd

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## QABot Web UI

OpenCode 机器人可视化交互界面在 [`qabot/`](qabot/README.md)，对应 CSDN 项目篇 25。

相关文档在 [`qaboot/`](qaboot/README.md)。

```bash
cd qabot
npm install
npm run dev
```

打开 `http://127.0.0.1:8080`。对话走 OpenCode Server（先启动 `opencode serve --port 4096`）。

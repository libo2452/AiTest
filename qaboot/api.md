# Web API

基址默认 `http://127.0.0.1:8080`。JSON 请求头：`Content-Type: application/json`。

## 健康与热加载

### `GET /api/health`

```json
{
  "ok": true,
  "service": "qabot-web",
  "time": "2026-09-17T03:02:28.101Z",
  "knowledgeDocs": 2,
    "opencode": {
      "baseUrl": "http://127.0.0.1:4096",
      "healthy": true,
      "version": "1.x"
    },
    "hotreload": {
    "watching": true,
    "pluginDir": ".../qabot/plugins",
    "plugins": [{ "name": "example-plugin.ts", "version": "1.0.0" }],
    "lastChange": null,
    "lastError": null
  }
}
```

### `GET /api/hotreload`

只返回上面的 `hotreload` 对象。

### `POST /api/knowledge/reload`

重新扫描 `knowledge/`，返回 `{ "ok": true, "count": 2 }`。

## 会话

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/sessions` | 列表，置顶优先 |
| POST | `/api/sessions` | body：`{ "title": "可选" }` |
| GET | `/api/sessions/:id` | 会话 + 消息 |
| PATCH | `/api/sessions/:id` | `{ "title"?, "pinned"? }` |
| DELETE | `/api/sessions/:id` | 级联删除消息 |

会话不存在时返回 `404` 和 `{ "error": "session not found" }`。

## 对话（SSE）

### `POST /api/chat`

```json
{ "sessionId": "可选，空则新建", "content": "你好" }
```

`content` 为空时 `400`。

响应头：

- `Content-Type: text/event-stream; charset=utf-8`
- `Cache-Control: no-cache, no-transform`
- `X-Accel-Buffering: no`

事件帧：

```
data: {"type":"meta","sessionId":"...","intent":{"type":"greeting","confidence":0.82,"reason":"..."}}

data: {"type":"delta","text":"你好，我是 QABot。"}

data: {"type":"done","sessionId":"...","messageId":"..."}
```

失败时发送 `{ "type": "error", "message": "..." }` 后结束流。

## 斜杠命令

在聊天内容里发送：

- `/help`
- `/list`
- `/create [标题]`
- `/switch <id>`
- `/pin` `/unpin`

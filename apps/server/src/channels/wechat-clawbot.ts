import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from "node:crypto";
import { db, now } from "../storage/database.js";
import { sessions } from "../storage/repositories.js";
import { chatRoutes } from "../routes/chat.js";

const API_BASE = "https://ilinkai.weixin.qq.com";
const CHANNEL_VERSION = "3.0.1";
const APP_CLIENT_VERSION = String(0x00030001);
type Credentials = { botToken: string; botId: string; baseUrl: string; userId: string };
type PendingLogin = { qrcode: string; image: string; baseUrl: string; status: string; redirectHost?: string };
type WeixinItem = { type?: number; text_item?: { text?: string }; voice_item?: { text?: string } };
type WeixinMessage = { message_id?: number; seq?: number; message_type?: number; message_state?: number; from_user_id?: string; context_token?: string; item_list?: WeixinItem[] };
const pending = new Map<string, PendingLogin>();
function channelLog(event: string, details: Record<string, unknown> = {}): void {
  console.info("[WeChat ClawBot]", JSON.stringify({ event, at: new Date().toISOString(), ...details }));
}
let monitor: AbortController | undefined;
let monitorTask: Promise<void> | undefined;

function setting(key: string): string | undefined {
  return (db.prepare("SELECT value FROM app_settings WHERE key=?").get(key) as { value: string } | undefined)?.value;
}
function saveSetting(key: string, value: string): void {
  db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(key, value, now());
}
function credentialKey(): Buffer {
  const secret = process.env.CHANNEL_CREDENTIALS_KEY;
  if (!secret || secret.length < 24) throw new Error("请在 .env 中配置至少 24 个字符的 CHANNEL_CREDENTIALS_KEY，用于加密微信 Bot 凭据");
  return createHash("sha256").update(secret).digest();
}
function saveCredentials(value: Credentials): void {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", credentialKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  saveSetting("wechat_clawbot_credentials", Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64"));
}
function loadCredentials(): Credentials | undefined {
  const encoded = setting("wechat_clawbot_credentials");
  if (!encoded) return undefined;
  const raw = Buffer.from(encoded, "base64");
  if (raw.length < 29) throw new Error("Stored WeChat credentials are invalid");
  const decipher = createDecipheriv("aes-256-gcm", credentialKey(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8")) as Credentials;
}
function commonHeaders(auth = true): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "iLink-App-Id": "bot",
    "iLink-App-ClientVersion": APP_CLIENT_VERSION,
    "X-WECHAT-UIN": Buffer.from(String(randomInt(0, 0x100000000))).toString("base64"),
  };
  if (auth) {
    const creds = loadCredentials();
    if (!creds) throw new Error("WeChat ClawBot is not connected");
    headers.AuthorizationType = "ilink_bot_token";
    headers.Authorization = "Bearer " + creds.botToken;
  }
  return headers;
}
function baseInfo() { return { channel_version: CHANNEL_VERSION, bot_agent: "AetherAgent/0.1.0" }; }
async function post<T>(baseUrl: string, path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(45000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const response = await fetch(new URL(path, baseUrl), {
    method: "POST", headers: commonHeaders(true), body: JSON.stringify({ ...body as object, base_info: baseInfo() }),
    signal: requestSignal,
  });
  if (!response.ok) throw new Error("WeChat API HTTP " + response.status);
  const data = await response.json() as T & { ret?: number; errcode?: number; errmsg?: string };
  if (data.ret !== undefined && data.ret !== 0) throw new Error(data.errmsg || "WeChat API returned " + data.ret);
  if (data.errcode !== undefined && data.errcode !== 0) throw new Error(data.errmsg || "WeChat API error " + data.errcode);
  return data;
}
export function extractText(message: WeixinMessage): string {
  return (message.item_list ?? []).map(item => item.type === 1 ? item.text_item?.text ?? "" : item.type === 3 ? item.voice_item?.text ?? "" : "").filter(Boolean).join("\n").trim();
}
function persistCursor(cursor: string): void { saveSetting("wechat_clawbot_updates_cursor", cursor); }
async function sendText(credentials: Credentials, toUserId: string, text: string, contextToken?: string): Promise<void> {
  const parts = text.match(/[\s\S]{1,3000}/g) ?? [text];
  for (const part of parts) {
    await post(credentials.baseUrl, "/ilink/bot/sendmessage", {
      msg: {
        from_user_id: "", to_user_id: toUserId, client_id: crypto.randomUUID(),
        message_type: 2, message_state: 2, ...(contextToken ? { context_token: contextToken } : {}),
        item_list: [{ type: 1, text_item: { text: part } }],
      },
    });
  }
}
async function processInboxMessage(messageId: string): Promise<void> {
  const row = db.prepare("SELECT payload,status,attempts FROM channel_inbox WHERE channel='wechat-clawbot' AND message_id=?")
    .get(messageId) as { payload: string; status: string; attempts: number } | undefined;
  if (!row || row.status === "processed" || row.attempts >= 5) return;
  db.prepare("UPDATE channel_inbox SET status='processing',attempts=attempts+1,last_error=NULL WHERE channel='wechat-clawbot' AND message_id=?").run(messageId);
  try {
    const message = JSON.parse(row.payload) as WeixinMessage;
    if (message.message_type !== 1 || !message.from_user_id) {
      db.prepare("UPDATE channel_inbox SET status='processed',processed_at=? WHERE channel='wechat-clawbot' AND message_id=?").run(now(), messageId);
      return;
    }
    const text = extractText(message);
    if (!text) {
      db.prepare("UPDATE channel_inbox SET status='processed',processed_at=? WHERE channel='wechat-clawbot' AND message_id=?").run(now(), messageId);
      return;
    }
    const userId = message.from_user_id;
    let conversation = db.prepare("SELECT session_id FROM channel_conversations WHERE channel='wechat-clawbot' AND external_user_id=?").get(userId) as { session_id: string } | undefined;
    let session = conversation ? sessions.get(conversation.session_id) : undefined;
    if (!session) {
      session = sessions.create({ userId: "local", channel: "wechat-clawbot", title: "微信 ClawBot · " + userId.slice(0, 20) });
      db.prepare("INSERT INTO channel_conversations(channel,external_user_id,session_id,context_token,updated_at) VALUES('wechat-clawbot',?,?,?,?) ON CONFLICT(channel,external_user_id) DO UPDATE SET session_id=excluded.session_id,context_token=excluded.context_token,updated_at=excluded.updated_at")
        .run(userId, String(session.id), message.context_token ?? null, now());
    } else if (message.context_token) {
      db.prepare("UPDATE channel_conversations SET context_token=?,updated_at=? WHERE channel='wechat-clawbot' AND external_user_id=?").run(message.context_token, now(), userId);
    }
    const response = await chatRoutes.request("/chat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, sessionId: session.id }),
    });
    const result = await response.json() as { content?: string; error?: string };
    const credentials = loadCredentials();
    if (!credentials) throw new Error("WeChat ClawBot was disconnected while processing a message");
    if (!response.ok) throw new Error(result.error ?? response.statusText ?? "Aether chat request failed");
    if (result.content) await sendText(credentials, userId, result.content, message.context_token);
    db.prepare("UPDATE channel_inbox SET status='processed',processed_at=?,last_error=NULL WHERE channel='wechat-clawbot' AND message_id=?").run(now(), messageId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    db.prepare("UPDATE channel_inbox SET status=CASE WHEN attempts>=5 THEN 'dead' ELSE 'failed' END,last_error=? WHERE channel='wechat-clawbot' AND message_id=?").run(message.slice(0, 2000), messageId);
    throw error;
  }
}
async function handleInbound(message: WeixinMessage): Promise<void> {
  if (message.message_type !== 1 || !message.from_user_id) return;
  const text = extractText(message);
  if (!text) return;
  const messageId = String(message.message_id ?? message.seq ?? "");
  if (!messageId) return;
  db.prepare("INSERT OR IGNORE INTO channel_inbox(channel,message_id,received_at,payload,status,attempts) VALUES('wechat-clawbot',?,?,?,'pending',0)")
    .run(messageId, now(), JSON.stringify(message));
  await processInboxMessage(messageId);
}
async function retryPendingInbox(): Promise<void> {
  const rows = db.prepare("SELECT message_id FROM channel_inbox WHERE channel='wechat-clawbot' AND status IN ('pending','failed','processing') AND attempts<5 ORDER BY received_at LIMIT 20")
    .all() as { message_id: string }[];
  for (const row of rows) {
    try { await processInboxMessage(row.message_id); }
    catch (error) { console.warn("[WeChat ClawBot] inbox retry failed:", error); }
  }
}
async function pollLoop(signal: AbortSignal): Promise<void> {
  const credentials = loadCredentials();
  if (!credentials) return;
  try { await post(credentials.baseUrl, "/ilink/bot/msg/notifystart", {}); } catch (error) { console.warn("[WeChat ClawBot] notifyStart failed:", error); }
  let cursor = setting("wechat_clawbot_updates_cursor") ?? "";
  while (!signal.aborted) {
    try {
      await retryPendingInbox();
      const response = await post<{ msgs?: WeixinMessage[]; get_updates_buf?: string }>(credentials.baseUrl, "/ilink/bot/getupdates", { get_updates_buf: cursor }, signal);
      if (response.get_updates_buf) cursor = response.get_updates_buf;
      for (const message of response.msgs ?? []) {
        if (signal.aborted) break;
        try { await handleInbound(message); } catch (error) { console.error("[WeChat ClawBot] message handling failed:", error); }
      }
      if (response.get_updates_buf) persistCursor(cursor);
    } catch (error) {
      if (signal.aborted) break;
      console.warn("[WeChat ClawBot] polling failed:", error);
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  }
  try { await post(credentials.baseUrl, "/ilink/bot/msg/notifystop", {}); } catch {}
}
export function startWeChatMonitor(): void {
  if (monitor && !monitor.signal.aborted) return;
  monitor = new AbortController();
  monitorTask = pollLoop(monitor.signal).catch(error => console.error("[WeChat ClawBot] monitor stopped:", error));
}
export async function stopWeChatMonitor(): Promise<void> {
  monitor?.abort();
  await monitorTask?.catch(() => undefined);
  monitor = undefined; monitorTask = undefined;
}
export async function sendWeChatNotificationForUser(userId: string, text: string): Promise<void> {
  const credentials = loadCredentials();
  if (!credentials) throw new Error("WeChat ClawBot is not connected");
  const row = db.prepare("SELECT cc.external_user_id,cc.context_token FROM channel_conversations cc JOIN sessions s ON s.id=cc.session_id WHERE cc.channel='wechat-clawbot' AND s.user_id=? ORDER BY cc.updated_at DESC LIMIT 1").get(userId) as { external_user_id: string; context_token?: string } | undefined;
  if (!row) throw new Error("No WeChat conversation is linked to this Aether user");
  await sendText(credentials, row.external_user_id, text, row.context_token);
}
export function wechatStatus() {
  const credentials = loadCredentials();
  return { connected: Boolean(credentials), botId: credentials?.botId, userId: credentials?.userId, polling: Boolean(monitor && !monitor.signal.aborted) };
}
export async function beginWeChatLogin(): Promise<{ loginId: string; qrCode: string; qrImage: string }> {
  channelLog("qr.create.start");
  const response = await fetch(API_BASE + "/ilink/bot/get_bot_qrcode?bot_type=3", {
    method: "POST", headers: {
      "Content-Type": "application/json", AuthorizationType: "ilink_bot_token",
      "iLink-App-Id": "bot", "iLink-App-ClientVersion": APP_CLIENT_VERSION,
      "X-WECHAT-UIN": Buffer.from(String(randomInt(0, 0x100000000))).toString("base64"),
    }, body: JSON.stringify({ local_token_list: [] }), signal: AbortSignal.timeout(15000),
  });
  channelLog("qr.create.response", { httpStatus: response.status, contentType: response.headers.get("content-type") });
  if (!response.ok) throw new Error("Unable to create WeChat QR code: HTTP " + response.status);
  const result = await response.json() as { qrcode?: string; qrcode_img_content?: string };
  channelLog("qr.create.payload", { hasCode: Boolean(result.qrcode), hasImage: Boolean(result.qrcode_img_content), imageLength: result.qrcode_img_content?.length ?? 0, imageFormat: result.qrcode_img_content?.startsWith("data:image/") ? "data-url" : result.qrcode_img_content?.startsWith("https://") ? "https-url" : "base64-or-unknown" });
  if (!result.qrcode || !result.qrcode_img_content) throw new Error("WeChat did not return a QR code");
  const loginId = crypto.randomUUID();
  pending.set(loginId, { qrcode: result.qrcode, image: result.qrcode_img_content, baseUrl: API_BASE, status: "wait" });
  channelLog("qr.create.success", { loginId });
  return { loginId, qrCode: result.qrcode, qrImage: result.qrcode_img_content };
}
export async function fetchWeChatQrImage(loginId: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  const login = pending.get(loginId);
  if (!login) throw new Error("Login session expired; please generate a new QR code");
  const source = login.image.trim();
  channelLog("qr.image.read", { loginId, sourceFormat: source.startsWith("data:image/") ? "data-url" : source.startsWith("https://") ? "https-url" : "base64-or-unknown", sourceLength: source.length });
  if (source.startsWith("data:image/")) {
    const comma = source.indexOf(",");
    if (comma < 0) throw new Error("Invalid WeChat QR image data");
    const metadata = source.slice(5, comma);
    if (!metadata.toLowerCase().includes(";base64")) throw new Error("WeChat QR data URL is not base64 encoded");
    const contentType = metadata.split(";")[0] ?? "image/png";
    if (!contentType.startsWith("image/")) throw new Error("Invalid WeChat QR image data");
    const bytes = Buffer.from(source.slice(comma + 1), "base64");
    if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw new Error("WeChat QR image is empty or too large");
    channelLog("qr.image.ready", { loginId, contentType, bytes: bytes.length });
    return { bytes, contentType };
  }
  if (!source.startsWith("https://")) {
    const bytes = Buffer.from(source, "base64");
    if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw new Error("Invalid WeChat QR image payload");
    channelLog("qr.image.ready", { loginId, contentType: "image/png", bytes: bytes.length });
    return { bytes, contentType: "image/png" };
  }
  const url = new URL(source);
  if (url.hostname !== "liteapp.weixin.qq.com" && !url.hostname.endsWith(".weixin.qq.com")) throw new Error("Untrusted WeChat QR image host");
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "follow" });
  if (!response.ok) throw new Error("Unable to fetch WeChat QR image: HTTP " + response.status);
  const finalUrl = new URL(response.url);
  if (finalUrl.hostname !== "liteapp.weixin.qq.com" && !finalUrl.hostname.endsWith(".weixin.qq.com")) throw new Error("WeChat QR image redirected to an untrusted host");
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!contentType.startsWith("image/")) throw new Error("WeChat QR endpoint did not return an image");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw new Error("WeChat QR image is empty or too large");
  channelLog("qr.image.ready", { loginId, contentType, bytes: bytes.length, httpStatus: response.status });
  return { bytes, contentType };
}
export async function pollWeChatLogin(loginId: string, verifyCode?: string): Promise<{ status: string; connected: boolean; redirectHost?: string }> {
  const login = pending.get(loginId);
  if (!login) throw new Error("Login session expired; please generate a new QR code");
  const url = new URL("/ilink/bot/get_qrcode_status", login.baseUrl);
  url.searchParams.set("qrcode", login.qrcode);
  if (verifyCode) url.searchParams.set("verify_code", verifyCode);
  const headers: Record<string, string> = { "iLink-App-Id": "bot", "iLink-App-ClientVersion": APP_CLIENT_VERSION };
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(40000) });
  if (!response.ok) throw new Error("WeChat QR status HTTP " + response.status);
  const result = await response.json() as { status?: string; bot_token?: string; ilink_bot_id?: string; baseurl?: string; ilink_user_id?: string; redirect_host?: string };
  login.status = result.status ?? "wait";
  channelLog("qr.login.status", { loginId, status: login.status });
  if (login.status === "scaned_but_redirect" && result.redirect_host) login.baseUrl = "https://" + result.redirect_host;
  if (login.status === "confirmed") {
    if (!result.bot_token || !result.ilink_bot_id || !result.ilink_user_id) throw new Error("WeChat login response is missing required credentials");
    saveCredentials({ botToken: result.bot_token, botId: result.ilink_bot_id, baseUrl: result.baseurl || login.baseUrl, userId: result.ilink_user_id });
    pending.delete(loginId);
    startWeChatMonitor();
    channelLog("qr.login.confirmed", { loginId });
    return { status: "confirmed", connected: true };
  }
  if (login.status === "expired" || login.status === "verify_code_blocked") {
    pending.delete(loginId);
  }
  return { status: login.status, connected: false, ...(login.redirectHost ? { redirectHost: login.redirectHost } : {}) };
}
export async function disconnectWeChat(): Promise<void> {
  await stopWeChatMonitor();
  db.prepare("DELETE FROM app_settings WHERE key IN ('wechat_clawbot_credentials','wechat_clawbot_updates_cursor')").run();
}

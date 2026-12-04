import { useEffect, useState } from "react";
import { MessageCircle, QrCode, RefreshCw, Unplug, ShieldCheck } from "lucide-react";

type Status = { connected: boolean; botId?: string; userId?: string; polling: boolean };
async function request(path: string, init?: RequestInit) {
  const response = await fetch("/api" + path, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? String(response.status));
  return data;
}
export default function WeChatClawBotPage() {
  const [status, setStatus] = useState<Status>({ connected: false, polling: false });
  const [loginId, setLoginId] = useState("");
  const [qrImage, setQrImage] = useState("");
  const [qrSrc, setQrSrc] = useState("");
  const [qrLoading, setQrLoading] = useState(false);
  const [loginStatus, setLoginStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const refresh = async () => { const data = await request("/channels/wechat-clawbot/status"); setStatus(data); };
  useEffect(() => { void refresh().catch(e => setError(String(e))); }, []);
  useEffect(() => {
    if (!qrImage) { setQrSrc(""); return; }
    let cancelled = false;
    let objectUrl = "";
    setQrLoading(true);
    setQrSrc("");
    void fetch(qrImage, { credentials: "same-origin", cache: "no-store" }).then(async response => {
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error ?? `二维码加载失败：HTTP ${response.status}`);
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.startsWith("image/")) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error ?? "服务端返回的内容不是二维码图片");
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error("二维码图片内容为空");
      objectUrl = URL.createObjectURL(blob);
      if (!cancelled) setQrSrc(objectUrl);
    }).catch(error => { if (!cancelled) setError(error instanceof Error ? error.message : String(error)); })
      .finally(() => { if (!cancelled) setQrLoading(false); });
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [qrImage]);
  useEffect(() => {
    if (!loginId) return;
    let stopped = false;
    const controller = new AbortController();
    let verifyCode = "";
    const poll = async () => {
      if (stopped) return;
      try {
        const data = await request("/channels/wechat-clawbot/login/" + loginId + (verifyCode ? "?verifyCode=" + encodeURIComponent(verifyCode) : ""), { signal: controller.signal });
        if (stopped) return;
        setLoginStatus(data.status);
        if (String(data.status).includes("need_verifycode")) { const pin = window.prompt("请输入微信手机上显示的验证码"); if (!pin) return; verifyCode = pin.trim(); } else if (data.status === "scaned") { verifyCode = ""; }
        if (data.connected) {
          setLoginId(""); setQrImage(""); setNotice("微信 ClawBot 已绑定，消息监听已启动。");
          await refresh(); return;
        }
        if (data.status === "expired" || data.status === "verify_code_blocked" || data.status === "binded_redirect") return;
        window.setTimeout(poll, 1200);
      } catch (e) {
        if (!stopped) { setError(e instanceof Error ? e.message : String(e)); window.setTimeout(poll, 3000); }
      }
    };
    void poll();
    return () => { stopped = true; controller.abort(); };
  }, [loginId]);
  const begin = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const data = await request("/channels/wechat-clawbot/login", { method: "POST" });
      setLoginId(data.loginId); setQrImage(data.qrImage); setLoginStatus("wait");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const disconnect = async () => {
    if (!window.confirm("确定解除微信 ClawBot 连接？")) return;
    setBusy(true); setError(""); setNotice("");
    try { await request("/channels/wechat-clawbot/disconnect", { method: "POST" }); setStatus({ connected: false, polling: false }); setNotice("微信连接已解除。"); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return <div className="content-panel" style={{ display: "grid", gap: 18 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <div><h2 style={{ margin: "0 0 6px" }}>微信 ClawBot</h2><p className="muted-text" style={{ margin: 0 }}>通过微信官方 ClawBot / iLink 通道，让你在微信中直接与 Aether Agent 对话。</p></div>
      <span className={status.connected ? "status-pill online" : "status-pill offline"}>{status.connected ? "已连接" : "未连接"}</span>
    </div>
    <div className="data-row"><div><strong>连接状态</strong><small>{status.polling ? "长轮询监听中" : status.connected ? "凭据已保存，等待监听启动" : "尚未绑定微信账号"}</small></div><b>{status.polling ? "在线" : status.connected ? "已绑定" : "离线"}</b></div>
    {status.connected ? <div className="data-row"><div><strong>微信账号</strong><small>Bot ID：{status.botId ?? "—"} · User ID：{status.userId ?? "—"}</small></div><button className="secondary-button danger" disabled={busy} onClick={() => void disconnect()}><Unplug size={14}/> 解除连接</button></div> :
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><button className="primary-button" disabled={busy || Boolean(loginId)} onClick={() => void begin()}><QrCode size={15}/> {busy ? "正在生成二维码…" : "扫码绑定微信"}</button><button className="secondary-button" onClick={() => void refresh()}><RefreshCw size={14}/> 刷新状态</button></div>}
    {loginId && <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 18, display: "grid", justifyItems: "center", gap: 10 }}>
      <strong>使用微信扫码绑定</strong>
      {qrLoading ? <div style={{ width: 240, height: 240, display: "grid", placeItems: "center" }}>正在加载二维码…</div> : qrSrc ? <img src={qrSrc} alt="微信 ClawBot 绑定二维码" style={{ width: 240, maxWidth: "100%", minHeight: 240, objectFit: "contain", background: "white", padding: 8, borderRadius: 8 }} /> : <div style={{ width: 240, minHeight: 80, display: "grid", placeItems: "center" }} className="muted-text">二维码暂不可用，请查看错误信息后重新生成</div>}
      <span className="muted-text">请使用微信「我 → 设置 → 插件 → 微信 ClawBot」扫码确认</span>
      <span className="status-pill">{loginStatus === "scaned" ? "已扫码，等待确认" : loginStatus === "wait" ? "等待扫码" : loginStatus}</span>
      <button className="secondary-button" onClick={() => { setLoginId(""); setQrImage(""); }}>取消绑定</button>
    </div>}
    {error && <div className="error-banner">{error}</div>}
    {notice && <div className="model-result success">{notice}</div>}
    <div style={{ display: "grid", gap: 8, padding: 14, background: "#0d1526", borderRadius: 9 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><ShieldCheck size={16}/><strong>接入说明</strong></div>
      <p className="muted-text" style={{ margin: 0 }}>Aether 使用腾讯 openclaw-weixin 项目公开的 iLink 接口流程，凭据在服务端使用 AES-256-GCM 加密保存。当前版本接收文本与语音转写文本，并回复文本；图片、视频和文件的下载/多模态处理将在后续阶段补齐。</p>
      <p className="muted-text" style={{ margin: 0 }}>首次启动前请在服务端 .env 设置 CHANNEL_CREDENTIALS_KEY（至少 24 个字符），并妥善备份。更换密钥后，已保存的微信凭据将无法解密，需要重新扫码绑定。</p>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><MessageCircle size={15}/><span className="muted-text">微信私聊消息会映射到独立会话，并进入 Aether Agent Runtime 与长期记忆流程。</span></div>
    </div>
  </div>;
}

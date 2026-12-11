import { useEffect,useState } from "react";
import { Plug,Save,RefreshCw,Unplug,ShieldCheck } from "lucide-react";
type Status={configured:boolean;connected:boolean;robotId?:string;allowedUsers?:string[];mtpHost?:string};
async function api(path:string,init?:RequestInit){const r=await fetch("/api"+path,{...init,headers:{"Content-Type":"application/json",...init?.headers}});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error??String(r.status));return d;}
export default function TTChannelPage(){
 const [status,setStatus]=useState<Status>({configured:false,connected:false}),[mtpHost,H]=useState("mtp.oppowork.com"),[robotAppId,A]=useState(""),[robotId,R]=useState(""),[secret,S]=useState(""),[users,U]=useState(""),[replyMode,M]=useState<"auto"|"quote">("auto"),[deviceName,D]=useState("Aether-Agent"),[busy,B]=useState(false),[error,E]=useState(""),[notice,N]=useState("");
 const refresh=async()=>{const d=await api("/channels/tt/status");setStatus(d);if(d.mtpHost)H(d.mtpHost);if(d.robotId)R(d.robotId);if(d.allowedUsers)U(d.allowedUsers.join("\n"));};
 useEffect(()=>{void refresh().catch(e=>E(String(e)));const timer=window.setInterval(()=>void refresh().catch(()=>{}),5000);return()=>window.clearInterval(timer);},[]);
 const save=async()=>{B(true);E("");N("");try{await api("/channels/tt/config",{method:"PUT",body:JSON.stringify({mtpHost,robotAppId,robotId,robotAppSecret:secret,allowedUsers:users.split(/[\n,，]/).map(x=>x.trim()).filter(Boolean),replyMode,deviceName})});S("");N("配置已加密保存，正在连接 TT 服务。");await refresh();}catch(e){E(e instanceof Error?e.message:String(e));}finally{B(false);}};
 const disconnect=async()=>{B(true);try{await api("/channels/tt/disconnect",{method:"POST"});N("TT 监听已停止。");await refresh();}catch(e){E(String(e));}finally{B(false);}};
 const field=(label:string,value:string,onChange:(v:string)=>void,type="text")=><label style={{display:"grid",gap:6}}><span className="muted-text">{label}</span><input className="text-input" type={type} value={value} onChange={e=>onChange(e.target.value)} /></label>;
 return <section className="content-panel" style={{display:"grid",gap:14}}>
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><h2 style={{margin:"0 0 6px"}}>TT 机器人</h2><p className="muted-text" style={{margin:0}}>通过 OPPO Work TT WebSocket 通道收发消息，并接入 Aether Agent 会话。</p></div><span className={status.connected?"status-pill online":"status-pill offline"}>{status.connected?"服务端已确认在线":status.configured?"连接中/离线":"未配置"}</span></div>
  <div className="data-row"><div><strong>连接状态</strong><small>{status.connected?"收到服务端 connected 确认包":status.configured?"等待 connected 确认或自动重连":"尚未保存机器人配置"}</small></div><b>{status.connected?"在线":"离线"}</b></div>
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:12}}>
   {field("MTP Host",mtpHost,H)}{field("Robot App ID",robotAppId,A)}{field("Robot ID",robotId,R)}{field("Robot App Secret（保存后加密，不回显）",secret,S,"password")}
   {field("Device Name",deviceName,D)}
   <label style={{display:"grid",gap:6}}><span className="muted-text">回复模式</span><select className="text-input" value={replyMode} onChange={e=>M(e.target.value as "auto"|"quote")}><option value="auto">自动（群聊引用，私聊直发）</option><option value="quote">始终引用回复</option></select></label>
  </div>
  <label style={{display:"grid",gap:6}}><span className="muted-text">允许的用户工号（每行一个，必填）</span><textarea className="text-input" rows={4} value={users} onChange={e=>U(e.target.value)} placeholder="例如：A12345&#10;B67890"/></label>
  <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="primary-button" disabled={busy||!secret.trim()} onClick={()=>void save()}><Save size={14}/>{busy?"保存中…":"保存配置并连接"}</button><button className="secondary-button" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={14}/>刷新状态</button>{status.configured&&<button className="secondary-button danger" disabled={busy} onClick={()=>void disconnect()}><Unplug size={14}/>断开连接</button>}</div>
  {error&&<div className="error-banner">{error}</div>}{notice&&<div className="model-result success">{notice}</div>}
  <div style={{display:"grid",gap:8,padding:14,background:"var(--surface-muted)",borderRadius:10}}><div style={{display:"flex",gap:8,alignItems:"center"}}><ShieldCheck size={16}/><strong>安全与协议说明</strong></div><p className="muted-text" style={{margin:0}}>机器人密钥使用 CHANNEL_CREDENTIALS_KEY 通过 AES-256-GCM 加密存储；仅允许列表中的 sender.userCode 可触发 Agent。服务端会校验连接 connected 确认包、每 30 秒发送心跳，并按 5 秒起步、1.5 倍退避自动重连。</p><p className="muted-text" style={{margin:0}}>服务端需设置至少 24 个字符的 CHANNEL_CREDENTIALS_KEY。当前接入支持文本、富文本文本/图片/文件占位符解析及去重；视频/语音仅提示暂不支持，附件二进制上传下载尚未接入。</p><div className="muted-text" style={{fontSize:12}}><Plug size={13}/> 会话按机器人、私聊/群聊、工号隔离。允许列表对私聊和群聊统一生效。</div></div>
 </section>;
}

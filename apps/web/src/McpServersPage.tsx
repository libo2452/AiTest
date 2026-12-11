import{useEffect,useState}from"react";import{RefreshCw,Save,Plug,Wifi,WifiOff}from"lucide-react";
type Status={id:string;name:string;status:string;tools:number;error?:string;lastConnectedAt?:string};
const example=`mcpServers:
  GDeals-mysql-osit:
    name: GDeals MySQL OSIT
    enabled: true
    transport: stdio
    command: uvx
    args: [--from, mysql-mcp-server, mysql_mcp_server]
    env:
      MYSQL_DATABASE: item
      MYSQL_HOST: osit-common-base-db.mysql
      MYSQL_PORT: "33066"
      MYSQL_USER: op_biz
      MYSQL_PASSWORD: "\${GDEALS_MYSQL_OSIT_PASSWORD}"
`;
async function api(path:string,init?:RequestInit){const r=await fetch("/api"+path,{...init,headers:{"Content-Type":"application/json",...init?.headers}});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error??String(r.status));return d;}
export default function McpServersPage(){const[content,C]=useState(example),[statuses,S]=useState<Status[]>([]),[busy,B]=useState(false),[error,E]=useState(""),[notice,N]=useState(""),[tools,T]=useState<any[]>([]);
const load=async()=>{B(true);E("");try{const d=await api("/mcp/config");C(d.content??"mcpServers: {}\n");S(d.status??[]);if(d.warning)E(d.warning);}catch(e){E(String(e));}finally{B(false);}};
useEffect(()=>{void load();},[]);
const save=async()=>{B(true);E("");N("");try{const d=await api("/mcp/config",{method:"PUT",body:JSON.stringify({content})});C(d.content??content);S(d.status??[]);N("YAML 已校验并保存，启用的 MCP Server 已尝试连接。");}catch(e){E(String(e));}finally{B(false);}};
const reconnect=async(id:string)=>{B(true);E("");try{await api("/mcp/servers/"+encodeURIComponent(id)+"/reconnect",{method:"POST"});const d=await api("/mcp/config");S(d.status??[]);const t=await api("/mcp/servers/"+encodeURIComponent(id)+"/tools");T(t.tools??[]);N("连接完成，已刷新工具列表。");}catch(e){E(String(e));}finally{B(false);}};
return <div className="content-panel mcp-config-page"><div className="skills-toolbar"><div><h2>MCP YAML 配置</h2><p className="muted-text">MCP 只从 YAML 文件读取，不再保存到 SQLite。默认路径：config/mcp/servers.yaml；可通过 MCP_CONFIG_PATH 指定其他文件。</p></div><button className="secondary-button" disabled={busy} onClick={()=>void load()}><RefreshCw size={14}/> 重新加载</button></div>
{error&&<div className="error-banner">{error}</div>}{notice&&<div className="model-result success">{notice}</div>}
<label className="mcp-yaml-label">servers.yaml<textarea className="field-area mcp-yaml-editor" spellCheck={false} value={content} onChange={e=>C(e.target.value)} placeholder={example}/></label>
<div className="mcp-actions"><button className="primary-button" disabled={busy} onClick={()=>void save()}><Save size={14}/> 校验并保存 YAML</button></div>
<div className="mcp-status-section"><h3>连接状态</h3>{statuses.length?statuses.map(s=><div className="data-row" key={s.id}><div><strong>{s.name||s.id}</strong><small>{s.id} · {s.tools} tools</small>{s.error&&<small className="error-text">{s.error}</small>}</div><span className="mcp-status-value">{s.status==="connected"?<Wifi size={14}/>:<WifiOff size={14}/>} {s.status}</span><button className="secondary-button" disabled={busy} onClick={()=>void reconnect(s.id)}><Plug size={14}/> 重连 / 查看工具</button></div>):<p className="muted-text">尚未配置 MCP Server</p>}</div>
{tools.length>0&&<div className="mcp-discovered-tools"><h3>已发现工具（{tools.length}）</h3>{tools.map(t=><div className="data-row" key={t.name}><div><strong>{t.name}</strong><small>{t.capability}</small><small>{t.description}</small></div></div>)}</div>}
<p className="settings-hint">敏感值请使用 <code>{'${ENV_NAME}'}</code> 占位符，并在 Aether 服务端环境变量中设置真实凭据。配置示例：</p><pre className="mcp-yaml-example">{example}</pre></div>;
}

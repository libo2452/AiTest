import { useEffect, useState } from "react";
import { Plus, Save, Trash2, RefreshCw, X } from "lucide-react";

type Service = {
  id: string; name: string; aliases: string[]; environments: ("test"|"staging"|"production")[];
  runtime: { language?: string; framework?: string; version?: string; platform?: string };
  repository: { url?: string; defaultBranch?: string; deployCommitRequired: boolean };
  dependencies: string[];
  observability: { logService?: string; metricsService?: string; traceService?: string };
  slo: { availabilityTarget?: string; latencyP95?: string };
};
const empty = (): Service => ({ id:"", name:"", aliases:[], environments:["test","staging","production"], runtime:{}, repository:{deployCommitRequired:true}, dependencies:[], observability:{}, slo:{} });
async function api(path:string, init?:RequestInit) {
  const response = await fetch("/api"+path, { ...init, headers: { "Content-Type":"application/json", ...init?.headers } });
  const data = await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error ?? String(response.status));
  return data;
}
const split = (value:string) => value.split(",").map(x=>x.trim()).filter(Boolean);
export default function ServicesPage() {
  const [services,setServices] = useState<Service[]>([]);
  const [form,setForm] = useState<Service>(empty());
  const [editing,setEditing] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const load = async () => { try { const data=await api("/services"); setServices(data.services??[]); setError(""); } catch(e) { setError(String(e)); } };
  useEffect(()=>{ void load(); },[]);
  const field = (key:string,value:string) => setForm(prev=>({...prev,[key]:value}));
  const nested = (group:"runtime"|"repository"|"observability"|"slo",key:string,value:string|boolean) => setForm(prev=>({...prev,[group]:{...prev[group],[key]:value}}));
  const edit = (service:Service) => { setForm(JSON.parse(JSON.stringify(service))); setEditing(true); setNotice(""); setError(""); };
  const reset = () => { setForm(empty()); setEditing(false); };
  const save = async () => {
    setBusy(true); setError(""); setNotice("");
    const payload:Service = {...form,aliases:typeof form.aliases==="string"?split(form.aliases as unknown as string):form.aliases,environments:form.environments,dependencies:typeof form.dependencies==="string"?split(form.dependencies as unknown as string):form.dependencies};
    try { await api("/services"+(editing?"/"+encodeURIComponent(form.id):""),{method:editing?"PUT":"POST",body:JSON.stringify(payload)}); setNotice(editing?"服务信息已更新":"服务已注册"); reset(); await load(); }
    catch(e) { setError(String(e)); } finally { setBusy(false); }
  };
  const remove = async (id:string) => {
    if(!window.confirm("确定删除服务 "+id+" 吗？")) return;
    setBusy(true); setError(""); setNotice("");
    try { await api("/services/"+encodeURIComponent(id),{method:"DELETE"}); if(form.id===id) reset(); setNotice("服务已删除"); await load(); }
    catch(e) { setError(String(e)); } finally { setBusy(false); }
  };
  const input = (label:string,value:string|undefined,onChange:(v:string)=>void,placeholder="") => <label className="service-field">{label}<input className="field-input" value={value??""} placeholder={placeholder} onChange={e=>onChange(e.target.value)}/></label>;
  return <div className="service-layout">
    <div className="content-panel">
      <div className="service-heading"><div><h2>服务注册表</h2><p className="muted-text">管理 Agent 诊断时使用的服务元数据，不在这里配置密钥或授权 MCP 操作。</p></div><button className="secondary-button" onClick={()=>void load()}><RefreshCw size={14}/> 刷新</button></div>
      {notice&&<div className="model-result success">{notice}</div>}{error&&<div className="model-result failure">{error}</div>}
      {!services.length&&<p className="muted-text">还没有注册服务。添加服务后，故障分析可以自动补充技术栈、依赖、代码仓库和观测平台信息。</p>}
      {services.map(service=><div className="service-row" key={service.id}><div><strong>{service.name}</strong><small>{service.id} · {service.environments.join(" / ")}</small><small>{[service.runtime.framework,service.runtime.version,service.runtime.platform].filter(Boolean).join(" · ")||"尚未填写运行时信息"}</small><small>依赖：{service.dependencies.join(", ")||"未配置"}</small><small>观测：{[service.observability.logService,service.observability.metricsService,service.observability.traceService].filter(Boolean).join(" / ")||"未配置"}</small></div><div className="service-actions"><button className="secondary-button" onClick={()=>edit(service)}>编辑</button><button className="secondary-button danger" disabled={busy} onClick={()=>void remove(service.id)}><Trash2 size={14}/></button></div></div>)}
    </div>
    <div className="content-panel">
      <div className="service-heading"><h2>{editing?"编辑服务":"注册新服务"}</h2>{editing&&<button className="icon-button" onClick={reset}><X size={16}/></button>}</div>
      <div className="service-form">
        {input("服务 ID",form.id,v=>field("id",v),"order-service")}
        {input("服务名称",form.name,v=>field("name",v),"Order Service")}
        {input("别名（逗号分隔）",form.aliases.join(", "),v=>setForm(p=>({...p,aliases:split(v)})),"order, orders")}
        <label className="service-field">运行环境<div className="service-checks">{(["test","staging","production"] as const).map(env=><label key={env}><input type="checkbox" checked={form.environments.includes(env)} onChange={e=>setForm(p=>({...p,environments:e.target.checked?[...p.environments,env]:p.environments.filter(x=>x!==env)}))}/>{env}</label>)}</div></label>
        <div className="service-subtitle">运行时</div>
        {input("语言",form.runtime.language,v=>nested("runtime","language",v),"Java")}
        {input("框架",form.runtime.framework,v=>nested("runtime","framework",v),"Spring Boot")}
        {input("版本",form.runtime.version,v=>nested("runtime","version",v),"3.x")}
        {input("部署平台",form.runtime.platform,v=>nested("runtime","platform",v),"Kubernetes")}
        <div className="service-subtitle">代码仓库</div>
        {input("仓库 URL",form.repository.url,v=>nested("repository","url",v),"https://github.com/org/repo")}
        {input("默认分支",form.repository.defaultBranch,v=>nested("repository","defaultBranch",v),"main")}
        <label className="service-field service-inline"><input type="checkbox" checked={form.repository.deployCommitRequired} onChange={e=>nested("repository","deployCommitRequired",e.target.checked)}/> 生产诊断要求提供实际部署 Commit</label>
        {input("依赖服务（逗号分隔）",form.dependencies.join(", "),v=>setForm(p=>({...p,dependencies:split(v)})),"postgresql, redis")}
        <div className="service-subtitle">可观测性来源标识</div>
        {input("日志平台",form.observability.logService,v=>nested("observability","logService",v),"loki")}
        {input("指标平台",form.observability.metricsService,v=>nested("observability","metricsService",v),"prometheus")}
        {input("Trace 平台",form.observability.traceService,v=>nested("observability","traceService",v),"tempo")}
        <div className="service-subtitle">SLO</div>
        {input("可用性目标",form.slo.availabilityTarget,v=>nested("slo","availabilityTarget",v),"99.9%")}
        {input("P95 延迟目标",form.slo.latencyP95,v=>nested("slo","latencyP95",v),"300ms")}
      </div>
      <div className="service-actions service-save"><button className="primary-button" disabled={busy||!form.id.trim()||!form.name.trim()||!form.environments.length} onClick={()=>void save()}><Save size={14}/>{busy?"保存中…":editing?"保存修改":"注册服务"}</button>{editing&&<button className="secondary-button" onClick={reset}>取消</button>}</div>
    </div>
  </div>;
}

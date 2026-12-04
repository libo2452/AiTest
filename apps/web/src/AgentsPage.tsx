import{useEffect,useState}from"react";
type Model={baseUrl:string;model:string;apiKeyEnv:string;apiKeyConfigured?:boolean};
type A={id:string;name:string;intents:string[];workflowId?:string;mode:"automatic"|"read_only"|"human_confirmation";requiredContext:string[];skillIds:string[];allowedCapabilities:string[];systemPrompt:string;environmentPolicy:string;model?:Model};
const empty:A={id:"",name:"",intents:[],mode:"automatic",requiredContext:[],skillIds:[],allowedCapabilities:[],systemPrompt:"",environmentPolicy:"",model:{baseUrl:"",model:"",apiKeyEnv:""}};
async function api(p:string,i?:RequestInit){const r=await fetch("/api"+p,{...i,headers:{"Content-Type":"application/json",...i?.headers}});const d=await r.json();if(!r.ok)throw Error(d.error);return d;}
const split=(s:string)=>s.split(/[\n,，]/).map(x=>x.trim()).filter(Boolean);
export default function AgentsPage(){const[list,L]=useState<A[]>([]),[a,S]=useState<A>(empty),[msg,M]=useState("");
const load=async()=>L((await api("/agents")).agents);
useEffect(()=>{void load().catch(e=>M(String(e)));},[]);
const field=(k:keyof A,v:any)=>S(x=>({...x,[k]:v}));
const modelField=(k:keyof Model,v:string)=>S(x=>({...x,model:{baseUrl:"",model:"",apiKeyEnv:"",...x.model,[k]:v}}));
const save=async()=>{const exists=list.some(x=>x.id===a.id);const payload={...a,model:a.model?.baseUrl.trim()&&a.model.model.trim()&&a.model.apiKeyEnv.trim()?a.model:undefined};await api("/agents"+(exists?"/"+a.id:""),{method:exists?"PUT":"POST",body:JSON.stringify(payload)});await load();M("Agent 已保存");};
const del=async(id:string)=>{if(!confirm("删除 Agent "+id+"？"))return;await api("/agents/"+id,{method:"DELETE"});if(a.id===id)S(empty);await load();};
const edit=(x:A)=>S({...x,model:x.model?{...x.model}:{baseUrl:"",model:"",apiKeyEnv:""}});
return <div className="content-panel"><h2>Agent Profile 管理</h2><p className="muted-text">每个 Agent 可独立指定 OpenAI-compatible 地址、模型名称和服务端密钥环境变量；不配置时继承系统默认模型。</p>{msg&&<p>{msg}</p>}<div className="task-layout"><div><button className="primary-button" onClick={()=>S({...empty})}>新建 Agent</button>{list.map(x=><div className="data-row" key={x.id}><button className="session-item" onClick={()=>edit(x)}><strong>{x.name}</strong><small>{x.id} · {x.intents.join(", ")}</small><small>{x.model?x.model.model+" · 独立模型":"使用系统默认模型"}</small></button><button className="secondary-button danger" onClick={()=>void del(x.id).catch(e=>M(String(e)))}>删除</button></div>)}</div><div>
<label>ID</label><input className="field-input" value={a.id} disabled={list.some(x=>x.id===a.id)} onChange={e=>field("id",e.target.value)}/>
<label>名称</label><input className="field-input" value={a.name} onChange={e=>field("name",e.target.value)}/>
<label>意图（每行一个）</label><textarea className="field-area" value={a.intents.join("\n")} onChange={e=>field("intents",split(e.target.value))}/>
<label>Workflow ID</label><input className="field-input" value={a.workflowId??""} onChange={e=>field("workflowId",e.target.value)}/>
<label>运行模式</label><select className="field-input" value={a.mode} onChange={e=>field("mode",e.target.value)}><option value="automatic">自动</option><option value="read_only">只读</option><option value="human_confirmation">人工确认</option></select>
{(["requiredContext","skillIds","allowedCapabilities"] as const).map(k=><div key={k}><label>{k}（每行一个）</label><textarea className="field-area" value={a[k].join("\n")} onChange={e=>field(k,split(e.target.value))}/></div>)}
<label>环境策略</label><textarea className="field-area" value={a.environmentPolicy} onChange={e=>field("environmentPolicy",e.target.value)}/>
<label>System Prompt</label><textarea className="field-area" style={{minHeight:140}} value={a.systemPrompt} onChange={e=>field("systemPrompt",e.target.value)}/>
<div className="subheading"><h3>独立模型配置（可选）</h3></div>
<p className="muted-text">留空则使用系统默认模型。API Key 不会提交到浏览器或写入 SQLite，只填写部署服务器上的环境变量名。</p>
<label>Base URL</label><input className="field-input" placeholder="https://api.example.com/v1" value={a.model?.baseUrl??""} onChange={e=>modelField("baseUrl",e.target.value)}/>
<label>模型名称</label><input className="field-input" placeholder="例如 gpt-4.1 / deepseek-chat" value={a.model?.model??""} onChange={e=>modelField("model",e.target.value)}/>
<label>API Key 环境变量名</label><input className="field-input" placeholder="例如 AETHER_INCIDENT_API_KEY" value={a.model?.apiKeyEnv??""} onChange={e=>modelField("apiKeyEnv",e.target.value)}/>
{a.model?.apiKeyConfigured!==undefined&&<small>{a.model.apiKeyConfigured?"服务端密钥已配置":"服务端密钥尚未配置"}</small>}
<button className="primary-button" disabled={!a.id||!a.name||!a.intents.length} onClick={()=>void save().catch(e=>M(String(e)))}>保存 Agent</button>
</div></div></div>}

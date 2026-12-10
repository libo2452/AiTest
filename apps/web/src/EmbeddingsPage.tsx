import{useEffect,useState}from"react";
type Config={provider:string;baseUrl:string;model:string;apiKeyConfigured:boolean;chunkSize:number;chunkOverlap:number;batchSize:number};
const empty:Config={provider:"OpenAI Compatible",baseUrl:"",model:"",apiKeyConfigured:false,chunkSize:900,chunkOverlap:120,batchSize:32};
async function api(path:string,init?:RequestInit){const r=await fetch("/api"+path,{...init,headers:{"Content-Type":"application/json",...init?.headers}});const d=await r.json();if(!r.ok)throw Error(d.error??String(r.status));return d;}
export default function EmbeddingsPage(){const[c,S]=useState(empty),[key,K]=useState(""),[message,M]=useState(""),[busy,B]=useState(false),[test,T]=useState<any>(null);
const load=async()=>{const d=await api("/embedding-config");S(d.config);};useEffect(()=>{void load().catch(e=>M(String(e)));},[]);
const set=(name:keyof Config,value:string|number)=>S(x=>({...x,[name]:value}));
const save=async()=>{B(true);M("");try{const d=await api("/embedding-config",{method:"PUT",body:JSON.stringify({...c,apiKey:key||undefined})});S(d.config);K("");M("向量化配置已保存");}catch(e){M(String(e));}finally{B(false);}};
const testConnection=async()=>{T({busy:true});try{T(await api("/embedding-config/test",{method:"POST"}));}catch(e){T({ok:false,error:String(e)});}};
return <div className="content-panel"><h2>向量化设置</h2><p className="muted-text">配置文本 Embedding 服务。它负责将知识库片段和长期记忆转换为向量；ChromaDB 只负责存储与检索。支持 OpenAI 兼容的 Embedding API。</p>
<div className="workflow-fields">
<label>服务商<input className="field-input" value={c.provider} onChange={e=>set("provider",e.target.value)}/></label>
<label>Base URL<input className="field-input" value={c.baseUrl} onChange={e=>set("baseUrl",e.target.value)} placeholder="https://api.example.com/v1"/></label>
<label>模型标识<input className="field-input" value={c.model} onChange={e=>set("model",e.target.value)} placeholder="例如 text-embedding-3-small"/></label>
<label>API Key<input className="field-input" type="password" autoComplete="new-password" value={key} onChange={e=>K(e.target.value)} placeholder={c.apiKeyConfigured?"已配置，留空保持不变":"输入 Embedding API Key"}/></label>
<label>切块长度（字符）<input className="field-input" type="number" min="100" max="8000" value={c.chunkSize} onChange={e=>set("chunkSize",Number(e.target.value))}/></label>
<label>切块重叠（字符）<input className="field-input" type="number" min="0" max={c.chunkSize-1} value={c.chunkOverlap} onChange={e=>set("chunkOverlap",Number(e.target.value))}/></label>
<label>Embedding 批量大小<input className="field-input" type="number" min="1" max="128" value={c.batchSize} onChange={e=>set("batchSize",Number(e.target.value))}/></label>
</div>
<div className="model-actions"><button className="primary-button" disabled={busy||!c.baseUrl||!c.model} onClick={()=>void save()}>{busy?"保存中…":"保存配置"}</button><button className="secondary-button" disabled={!c.apiKeyConfigured&&!key} onClick={()=>void testConnection()}>测试 Embedding</button></div>
{message&&<p className="settings-hint">{message}</p>}{test&&<div className={test.ok?"model-result success":test.busy?"model-result":"model-result failure"}>{test.busy?"正在调用 Embedding API…":test.ok?"连接成功 · "+test.model+" · 向量维度 "+test.dimension+" · "+test.latencyMs+" ms":"连接失败："+test.error}</div>}
<div className="workflow-safety"><strong>向量模型注意事项</strong><p>同一个 Chroma Collection 中的向量必须使用相同维度。更换 Embedding 模型或维度后，旧向量不能直接与新向量混合检索，需要重新向量化知识库和记忆。切块长度或重叠参数只影响新导入内容；修改后如需统一效果，也应执行全量重建索引。</p></div>
</div>}

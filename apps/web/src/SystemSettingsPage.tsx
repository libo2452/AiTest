import{useState}from"react";
import{Settings,BrainCircuit,Plug,Database}from"lucide-react";
import ModelsPage from"./ModelsPage";
import McpServersPage from"./McpServersPage";
import EmbeddingsPage from"./EmbeddingsPage";
type Tab="models"|"mcp"|"embeddings"|"storage";
const tabs:{id:Tab;label:string;description:string;icon:typeof Settings}[]=[
{id:"models",label:"模型",description:"模型服务商、API 地址、密钥与默认模型",icon:BrainCircuit},
{id:"mcp",label:"MCP",description:"MCP Server、连接状态与工具能力",icon:Plug},
{id:"embeddings",label:"向量化",description:"Embedding 模型、切块策略与全量重建",icon:Database},
{id:"storage",label:"存储与基础",description:"当前存储与身份认证组件",icon:Settings}
];
export default function SystemSettingsPage(){
 const[active,setActive]=useState<Tab>("models");
 return <div className="system-settings">
  <div className="system-settings-intro"><div><h2>系统配置</h2><p>集中管理 Aether Agent 的基础设施与运行配置。选择下方页签切换不同配置模块。</p></div></div>
  <div className="system-config-tabs" role="tablist" aria-label="系统配置分类">
   {tabs.map(({id,label,description,icon:Icon})=><button type="button" role="tab" aria-selected={active===id} className={active===id?"system-config-tab active":"system-config-tab"} key={id} onClick={()=>setActive(id)}><Icon size={17}/><span><strong>{label}</strong><small>{description}</small></span></button>)}
  </div>
  <div className="system-config-content">
   {active==="models"&&<ModelsPage/>}
   {active==="mcp"&&<McpServersPage/>}
   {active==="embeddings"&&<EmbeddingsPage/>}
   {active==="storage"&&<div className="content-panel"><h2>存储与基础配置</h2><p className="settings-hint">当前版本使用以下基础组件。数据库连接与认证密钥由服务端环境及持久化层管理，此页展示运行架构，不暴露服务端密钥。</p><div className="data-row"><span>消息与业务数据</span><b>SQLite · Repository 抽象</b></div><div className="data-row"><span>向量数据库</span><b>ChromaDB · VectorStore 抽象</b></div><div className="data-row"><span>身份认证</span><b>GitHub OAuth / 本地开发模式</b></div><div className="data-row"><span>配置安全</span><b>API Key 服务端加密存储</b></div></div>}
  </div>
 </div>;
}

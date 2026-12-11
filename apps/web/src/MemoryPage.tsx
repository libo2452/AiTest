import { useCallback, useEffect, useState } from "react";
import { Brain, Plus, Search, Pencil, Trash2, X, Save, RefreshCw, Archive, ArchiveRestore, History } from "lucide-react";
type Memory = { id:string; content:string; category:string; source_session_id?:string|null; source_session_title?:string|null; created_at:string; updated_at:string; archived_at?:string|null; importance?:number; expires_at?:string|null };
type Episode = { id:string; session_id:string; summary:string; source_session_title?:string|null; created_at:string; updated_at:string };
type Suggestion = { id:string; content:string; category:string; duplicate_memory_id?:string|null; existing_memory_content?:string|null; created_at:string };
async function request(path:string, init?:RequestInit) {
  const response=await fetch("/api"+path,{...init,headers:{"Content-Type":"application/json",...init?.headers}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error??String(response.status));
  return data;
}
const categories=["general","preference","profile","project","work","technical"];
export default function MemoryPage() {
  const [memories,setMemories]=useState<Memory[]>([]);
  const [episodes,setEpisodes]=useState<Episode[]>([]);
  const [suggestions,setSuggestions]=useState<Suggestion[]>([]);
  const [query,setQuery]=useState("");
  const [category,setCategory]=useState("");
  const [showArchived,setShowArchived]=useState(false);
  const [history,setHistory]=useState<{id:string;content:string;changed_at:string;change_type:string}[]>([]);
  const [editing,setEditing]=useState<Memory|null>(null);
  const [editorOpen,setEditorOpen]=useState(false);
  const [content,setContent]=useState("");
  const [editCategory,setEditCategory]=useState("general");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const load=useCallback(async()=>{
    setBusy(true);setError("");
    try { const params=new URLSearchParams();if(query.trim())params.set("q",query.trim());if(category)params.set("category",category);if(showArchived)params.set("archived","1");const [data,episodeData,suggestionData]=await Promise.all([request("/memories?"+params.toString()),request("/memory/episodes?limit=50"),request("/memory/suggestions?limit=100")]);setMemories(data.memories??[]);setEpisodes(episodeData.episodes??[]);setSuggestions(suggestionData.suggestions??[]); }
    catch(e){setError(e instanceof Error?e.message:String(e));} finally{setBusy(false);}
  },[query,category,showArchived]);
  useEffect(()=>{void load();},[load]);
  const beginCreate=()=>{setEditing(null);setEditorOpen(true);setContent("");setEditCategory("general");setNotice("");};
  const beginEdit=(m:Memory)=>{setEditing(m);setEditorOpen(true);setContent(m.content);setEditCategory(m.category);setNotice("");};
  const save=async()=>{
    if(!content.trim()||busy)return;setBusy(true);setError("");setNotice("");
    try{
      const body=JSON.stringify({content:content.trim(),category:editCategory});
      const result=editing?await request("/memories/"+editing.id,{method:"PUT",body}):await request("/memories",{method:"POST",body});
      setEditing(null);setEditorOpen(false);setContent("");
      setNotice(result.indexed?"记忆已保存并完成语义索引。":"记忆已保存到 SQLite；语义索引暂不可用，可稍后重试。");
      await load();
    }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
  };
  const reviewSuggestion=async(s:Suggestion,action:"create"|"update"|"reject")=>{
    if(busy)return;setBusy(true);setError("");setNotice("");
    try{
      if(action==="reject")await request("/memory/suggestions/"+s.id+"/reject",{method:"POST"});
      else await request("/memory/suggestions/"+s.id+"/approve",{method:"POST",body:JSON.stringify({action})});
      setNotice(action==="reject"?"已忽略这条记忆建议。":action==="update"?"已更新已有长期记忆。":"已保存为长期记忆。");
      await load();
    }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
  };
  const lifecycle=async(m:Memory,action:"archive"|"restore")=>{setBusy(true);setError("");try{await request("/memories/"+m.id+"/"+action,{method:"POST"});setNotice(action==="archive"?"记忆已归档。":"记忆已恢复。");await load();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}};
  const showHistory=async(m:Memory)=>{try{const data=await request("/memories/"+m.id+"/versions");setHistory(data.versions??[]);setNotice("已加载记忆版本历史。");}catch(e){setError(e instanceof Error?e.message:String(e));}};
  const remove=async(m:Memory)=>{
    if(!window.confirm("确定删除这条长期记忆？此操作不可撤销。"))return;
    setBusy(true);setError("");
    try{await request("/memories/"+m.id,{method:"DELETE"});if(editing?.id===m.id){setEditing(null);setEditorOpen(false);}await load();}
    catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
  };
  return <div className="content-panel" style={{display:"grid",gap:18}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
      <div><h2 style={{margin:"0 0 6px"}}>长期记忆库</h2><p className="muted-text" style={{margin:0}}>管理 Aether 在对话中使用的个人事实、偏好和项目背景。记忆原文保存在 SQLite，语义索引由 ChromaDB 提供。</p></div>
      <button className="primary-button" onClick={beginCreate}><Plus size={15}/> 新增记忆</button>
    </div>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
      <div style={{display:"flex",alignItems:"center",gap:8,flex:"1 1 240px"}}><Search size={16}/><input className="field-input" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")void load();}} placeholder="搜索记忆内容"/></div>
      <select className="field-input" style={{maxWidth:180}} value={category} onChange={e=>setCategory(e.target.value)}><option value="">全部分类</option>{categories.map(x=><option key={x} value={x}>{x}</option>)}</select>
      <button className="secondary-button" onClick={()=>setShowArchived(x=>!x)} disabled={busy}>{showArchived?"查看有效记忆":"查看已归档"}</button><button className="secondary-button" onClick={()=>void load()} disabled={busy}><RefreshCw size={14}/> 刷新</button>
    </div>
    {error&&<div className="error-banner">{error}</div>}{notice&&<div className="model-result success">{notice}</div>}
    {editorOpen&&<div style={{border:"1px solid var(--border)",borderRadius:12,padding:16,display:"grid",gap:10}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><strong>{editing?"编辑记忆":"新增记忆"}</strong><button className="icon-button" onClick={()=>{setEditing(null);setEditorOpen(false);setContent("");}}><X size={16}/></button></div>
      <textarea className="field-area" rows={5} value={content} onChange={e=>setContent(e.target.value)} placeholder="例如：我主要使用 Java 21 和 Spring Boot 开发后端服务。"/>
      <select className="field-input" value={editCategory} onChange={e=>setEditCategory(e.target.value)}>{categories.map(x=><option key={x} value={x}>{x}</option>)}</select>
      <div style={{display:"flex",gap:8}}><button className="primary-button" disabled={busy||!content.trim()} onClick={()=>void save()}><Save size={14}/> 保存</button><button className="secondary-button" onClick={()=>{setEditing(null);setEditorOpen(false);setContent("");}}>取消</button></div>
    </div>}
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><strong>{showArchived?"已归档":"有效"}记忆 · {memories.length} 条</strong><span className="muted-text">按最近更新时间排序</span></div>
    {busy&&memories.length===0?<p className="muted-text">正在加载…</p>:memories.length===0?<div className="empty-state"><Brain/><h3>还没有长期记忆</h3><p>可以手动新增，或在对话中明确告诉 Aether“记住……”</p><button className="primary-button" onClick={beginCreate}>创建第一条记忆</button></div>:
      <div style={{display:"grid",gap:10}}>{memories.map(m=><article key={m.id} style={{border:"1px solid var(--border)",borderRadius:12,padding:14,display:"grid",gap:9}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"flex-start"}}><div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><span className="status-pill">{m.category}</span><small className="muted-text">{new Date(m.updated_at).toLocaleString()}</small></div><div style={{display:"flex",gap:6}}><button className="icon-button" title="版本历史" onClick={()=>void showHistory(m)}><History size={15}/></button>{showArchived?<button className="icon-button" title="恢复" disabled={busy} onClick={()=>void lifecycle(m,"restore")}><ArchiveRestore size={15}/></button>:<><button className="icon-button" title="编辑" onClick={()=>beginEdit(m)}><Pencil size={15}/></button><button className="icon-button" title="归档" disabled={busy} onClick={()=>void lifecycle(m,"archive")}><Archive size={15}/></button></>}<button className="icon-button" title="永久删除" disabled={busy} onClick={()=>void remove(m)}><Trash2 size={15}/></button></div></div>
        <div style={{whiteSpace:"pre-wrap",lineHeight:1.65}}>{m.content}</div><small className="muted-text">重要性：{m.importance??3}/5 {m.expires_at?`· 到期：${new Date(m.expires_at).toLocaleDateString()}`:"· 永不过期"}</small>{(m.source_session_title||m.source_session_id)&&<small className="muted-text">来源对话：{m.source_session_title??m.source_session_id}</small>}
      </article>)}</div>}
    {history.length>0&&<section style={{border:"1px solid var(--border)",borderRadius:12,padding:14,display:"grid",gap:8}}><strong>记忆版本历史</strong>{history.map(v=><div key={v.id} style={{borderTop:"1px solid var(--border)",paddingTop:8}}><small className="muted-text">{new Date(v.changed_at).toLocaleString()} · {v.change_type}</small><div style={{whiteSpace:"pre-wrap"}}>{v.content}</div></div>)}<button className="secondary-button" onClick={()=>setHistory([])}>关闭历史</button></section>}
    <section style={{display:"grid",gap:10}}>
      <div><h2 style={{margin:"0 0 5px"}}>待确认的记忆建议</h2><p className="muted-text" style={{margin:0}}>Aether 会从对话中识别可能长期有用的偏好、项目约定和稳定背景；未经确认不会自动写入长期记忆。</p></div>
      {suggestions.length===0?<p className="muted-text">暂无待确认建议。你可以继续正常对话，Aether 会在发现可能值得长期保存的信息时列在这里。</p>:suggestions.map(item=><article key={item.id} style={{border:"1px solid var(--border)",borderRadius:12,padding:14,display:"grid",gap:9}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><span className="status-pill">{item.category}</span><small className="muted-text">{new Date(item.created_at).toLocaleString()}</small></div>
        <div style={{whiteSpace:"pre-wrap",lineHeight:1.65}}>{item.content}</div>
        {item.existing_memory_content&&<div style={{padding:10,borderRadius:8,background:"var(--surface-secondary)"}}><small className="muted-text">可能与已有记忆重复，确认后可选择更新：</small><div style={{whiteSpace:"pre-wrap",marginTop:5}}>{item.existing_memory_content}</div></div>}
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {item.duplicate_memory_id&&<button className="primary-button" disabled={busy} onClick={()=>void reviewSuggestion(item,"update")}>更新已有记忆</button>}
          <button className={item.duplicate_memory_id?"secondary-button":"primary-button"} disabled={busy} onClick={()=>void reviewSuggestion(item,"create")}>保存为新记忆</button>
          <button className="secondary-button" disabled={busy} onClick={()=>void reviewSuggestion(item,"reject")}>忽略</button>
        </div>
      </article>)}
    </section>
    <section style={{display:"grid",gap:10,marginTop:22}}>
      <div><h2 style={{margin:"0 0 5px"}}>会话记忆</h2><p className="muted-text" style={{margin:0}}>每轮对话完成后自动更新摘要，用于跨会话回顾；原文保存在 SQLite，语义索引由 ChromaDB 提供。</p></div>
      {episodes.length===0?<p className="muted-text">完成一轮对话后，这里会出现会话摘要。</p>:episodes.map(e=><article key={e.id} style={{border:"1px solid var(--border)",borderRadius:12,padding:14,display:"grid",gap:8}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><strong>{e.source_session_title??"历史会话"}</strong><small className="muted-text">{new Date(e.updated_at).toLocaleString()}</small></div>
        <div style={{whiteSpace:"pre-wrap",lineHeight:1.65}}>{e.summary}</div>
      </article>)}
    </section>
  </div>;
}

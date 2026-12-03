import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  Activity, Bot, Brain, Database, FileText, LayoutDashboard,
  MessageSquare, Plug, Settings, ShieldCheck, Sparkles,
} from "lucide-react";

type Health = { status: string; service: string; timestamp: string };

const navigation = [
  { label: "总览", icon: LayoutDashboard, active: true },
  { label: "对话中心", icon: MessageSquare },
  { label: "Agent 管理", icon: Bot },
  { label: "消息记录", icon: Database },
  { label: "长期记忆", icon: Brain },
  { label: "知识库", icon: FileText },
  { label: "渠道与插件", icon: Plug },
  { label: "系统设置", icon: Settings },
];

export default function App() {
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((response) => response.json())
      .then((data: Health) => setHealth(data))
      .catch(() => setHealth(null));
  }, []);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Sparkles size={20} /></div>
          <div><strong>AETHER</strong><span>AGENT PLATFORM</span></div>
        </div>
        <div className="workspace-label">工作空间</div>
        <nav>
          {navigation.map(({ label, icon: Icon, active }) => (
            <a className={active ? "nav-item active" : "nav-item"} href="#" key={label}>
              <Icon size={17} /><span>{label}</span>
              {label === "对话中心" && <i className="nav-dot" />}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="user-avatar">A</div>
          <div className="user-info"><strong>本地工作空间</strong><span>开发环境</span></div>
          <Settings size={16} className="muted-icon" />
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">工作空间 <span>/</span> 总览</div>
          <div className="topbar-right">
            <span className="environment"><i /> LOCAL</span>
            <div className="top-avatar">A</div>
          </div>
        </header>

        <section className="page">
          <div className="page-heading">
            <div>
              <div className="eyebrow">PERSONAL AI OPERATING SYSTEM</div>
              <h1>欢迎使用 Aether Agent</h1>
              <p>构建、管理和观察你的智能体。</p>
            </div>
            <button className="primary-button"><Sparkles size={16} /> 创建 Agent</button>
          </div>

          <div className="status-banner">
            <div className="status-icon"><Activity size={19} /></div>
            <div className="status-copy">
              <strong>运行环境状态</strong>
              <span>{health ? "API 服务已连接，基础工程运行正常。" : "正在连接 API 服务，请确认后端已启动。"}</span>
            </div>
            <div className={health ? "status-pill online" : "status-pill offline"}>
              <i /> {health ? "服务正常" : "未连接"}
            </div>
          </div>

          <div className="section-title"><h2>平台模块</h2><span>逐步构建中</span></div>
          <div className="module-grid">
            <Module icon={<Bot />} title="Agent Runtime" description="可复用的 Agent 定义、执行上下文与工具调用。" tag="MVP-002" />
            <Module icon={<MessageSquare />} title="消息与会话" description="多渠道消息接入、会话隔离与完整执行记录。" tag="MVP-003" />
            <Module icon={<Brain />} title="长期记忆" description="记忆提取、语义检索和可视化维护。" tag="MVP-007" />
            <Module icon={<FileText />} title="知识库 RAG" description="文档解析、向量检索和知识来源追踪。" tag="MVP-008" />
          </div>

          <div className="bottom-grid">
            <section className="panel">
              <div className="panel-heading"><h2>开发路线</h2><span>01 / 09</span></div>
              <div className="milestone"><div className="milestone-check"><ShieldCheck size={16} /></div><div><strong>工程基础</strong><span>TypeScript Monorepo、API 与 Web 控制台</span></div><b>进行中</b></div>
              <div className="milestone pending"><div className="milestone-number">02</div><div><strong>Agent Core</strong><span>Runtime、模型 Provider、Tool Registry</span></div><b>待开始</b></div>
              <div className="milestone pending"><div className="milestone-number">03</div><div><strong>持久化存储</strong><span>SQLite Repository、消息与事件</span></div><b>待开始</b></div>
            </section>
            <section className="panel system-panel">
              <div className="panel-heading"><h2>系统信息</h2><Settings size={16} /></div>
              <Info label="应用版本" value="0.2.0 · MVP" />
              <Info label="后端服务" value={health?.service ?? "等待连接"} />
              <Info label="关系型数据库" value="SQLite · 规划中" />
              <Info label="向量数据库" value="ChromaDB · 规划中" />
            </section>
          </div>
          <footer> AETHER AGENT <span>·</span> Built for reusable, persistent intelligence.</footer>
        </section>
      </main>
    </div>
  );
}

function Module({ icon, title, description, tag }: { icon: ReactNode; title: string; description: string; tag: string }) {
  return <article className="module-card"><div className="module-icon">{icon}</div><div className="module-tag">{tag}</div><h3>{title}</h3><p>{description}</p><div className="module-link">查看模块 <span>↗</span></div></article>;
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="info-row"><span>{label}</span><strong>{value}</strong></div>;
}

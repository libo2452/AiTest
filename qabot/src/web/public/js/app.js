(function initApp() {
  const state = {
    sessions: [],
    currentId: localStorage.getItem("qabot.sessionId") || "",
    streaming: false,
  };

  const els = {
    sidebar: document.getElementById("sidebar"),
    sessionList: document.getElementById("sessionList"),
    sessionSearch: document.getElementById("sessionSearch"),
    healthStatus: document.getElementById("healthStatus"),
    chatTitle: document.getElementById("chatTitle"),
    intentHint: document.getElementById("intentHint"),
    messages: document.getElementById("messages"),
    composer: document.getElementById("composer"),
    promptInput: document.getElementById("promptInput"),
    streamStatus: document.getElementById("streamStatus"),
    sendBtn: document.getElementById("sendBtn"),
    pinBtn: document.getElementById("pinBtn"),
    deleteBtn: document.getElementById("deleteBtn"),
  };

  function escapeHtml(text) {
    return text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  function currentSession() {
    return state.sessions.find((item) => item.id === state.currentId) || null;
  }

  function renderSessions() {
    const keyword = els.sessionSearch.value.trim().toLowerCase();
    const items = state.sessions.filter((item) => item.title.toLowerCase().includes(keyword));
    els.sessionList.innerHTML = items
      .map((item) => {
        const active = item.id === state.currentId ? "active" : "";
        const pin = item.pinned ? "置顶 · " : "";
        return `<button class="session-item ${active}" data-id="${item.id}" type="button">
          <div>${escapeHtml(item.title)}</div>
          <small>${pin}${new Date(item.updatedAt).toLocaleString()}</small>
        </button>`;
      })
      .join("");
    els.sessionList.querySelectorAll("[data-id]").forEach((node) => {
      node.addEventListener("click", () => selectSession(node.getAttribute("data-id")));
    });
  }

  function renderEmpty() {
    els.messages.innerHTML = `<div class="empty-state">
      <h2>给 OpenCode 机器人一张脸</h2>
      <p>在浏览器里完成富文本聊天、代码高亮、会话管理和流式回复。输入 /help 查看斜杠命令。</p>
    </div>`;
  }

  function appendBubble(role, content, streaming = false) {
    const empty = els.messages.querySelector(".empty-state");
    if (empty) empty.remove();
    const div = document.createElement("article");
    div.className = `bubble ${role}${streaming ? " streaming" : ""}`;
    div.innerHTML = role === "assistant" ? window.renderMarkdown(content) : escapeHtml(content).replaceAll("\n", "<br>");
    els.messages.appendChild(div);
    els.messages.scrollTop = els.messages.scrollHeight;
    return div;
  }

  async function refreshHealth() {
    try {
      const health = await window.qabotApi.health();
      const hr = health.hotreload;
      const oc = health.opencode || {};
      const ocLabel = oc.healthy
        ? `OpenCode 已连接 ${oc.version || ""}`.trim()
        : `OpenCode 未连接 ${oc.baseUrl || ""}`.trim();
      els.healthStatus.innerHTML = `服务正常<br>${ocLabel}<br>知识库 ${health.knowledgeDocs} 篇<br>热加载 ${hr.watching ? "监听中" : "未启动"} · 插件 ${hr.plugins.length}`;
    } catch (error) {
      els.healthStatus.textContent = `连接失败：${error.message}`;
    }
  }

  async function refreshSessions() {
    const data = await window.qabotApi.listSessions();
    state.sessions = data.sessions || [];
    if (!state.currentId && state.sessions[0]) state.currentId = state.sessions[0].id;
    renderSessions();
    const selected = currentSession();
    els.pinBtn.textContent = selected?.pinned ? "取消置顶" : "置顶";
    els.chatTitle.textContent = selected?.title || "选择或创建一个会话";
  }

  async function selectSession(id) {
    state.currentId = id;
    localStorage.setItem("qabot.sessionId", id);
    const detail = await window.qabotApi.getSession(id);
    els.chatTitle.textContent = detail.session.title;
    els.pinBtn.textContent = detail.session.pinned ? "取消置顶" : "置顶";
    els.messages.innerHTML = "";
    if (!detail.messages.length) {
      renderEmpty();
    } else {
      detail.messages.forEach((message) => appendBubble(message.role, message.content));
    }
    renderSessions();
    els.sidebar.classList.remove("open");
  }

  async function ensureSession() {
    if (state.currentId && state.sessions.some((item) => item.id === state.currentId)) {
      return state.currentId;
    }
    const created = await window.qabotApi.createSession();
    state.currentId = created.session.id;
    localStorage.setItem("qabot.sessionId", state.currentId);
    await refreshSessions();
    return state.currentId;
  }

  async function sendMessage(content) {
    if (state.streaming) return;
    const sessionId = await ensureSession();
    appendBubble("user", content);
    const assistant = appendBubble("assistant", "", true);
    let full = "";
    state.streaming = true;
    els.sendBtn.disabled = true;
    els.streamStatus.textContent = "生成中…";
    try {
      await window.qabotApi.sendChat(sessionId, content, (event) => {
        if (event.type === "meta") {
          const intent = event.intent;
          els.intentHint.textContent = intent
            ? `意图：${intent.type} · ${intent.reason}`
            : els.intentHint.textContent;
          if (event.sessionId) state.currentId = event.sessionId;
        }
        if (event.type === "delta") {
          full += event.text || "";
          assistant.innerHTML = window.renderMarkdown(full);
          els.messages.scrollTop = els.messages.scrollHeight;
        }
        if (event.type === "error") {
          full = `请求失败：${event.message}`;
          assistant.innerHTML = window.renderMarkdown(full);
        }
      });
    } catch (error) {
      assistant.innerHTML = window.renderMarkdown(`请求失败：${error.message}`);
    } finally {
      assistant.classList.remove("streaming");
      state.streaming = false;
      els.sendBtn.disabled = false;
      els.streamStatus.textContent = "就绪";
      await refreshSessions();
    }
  }

  document.getElementById("newSessionBtn").addEventListener("click", async () => {
    const created = await window.qabotApi.createSession();
    await refreshSessions();
    await selectSession(created.session.id);
    els.promptInput.focus();
  });

  document.getElementById("toggleSidebar").addEventListener("click", () => {
    els.sidebar.classList.toggle("open");
  });

  els.sessionSearch.addEventListener("input", renderSessions);

  els.pinBtn.addEventListener("click", async () => {
    const selected = currentSession();
    if (!selected) return;
    await window.qabotApi.updateSession(selected.id, { pinned: !selected.pinned });
    await refreshSessions();
  });

  els.deleteBtn.addEventListener("click", async () => {
    const selected = currentSession();
    if (!selected) return;
    if (!confirm("删除这个会话？消息会一并清除。")) return;
    await window.qabotApi.deleteSession(selected.id);
    localStorage.removeItem("qabot.sessionId");
    state.currentId = "";
    await refreshSessions();
    if (state.currentId) await selectSession(state.currentId);
    else renderEmpty();
  });

  els.composer.addEventListener("submit", async (event) => {
    event.preventDefault();
    const content = els.promptInput.value.trim();
    if (!content) return;
    els.promptInput.value = "";
    await sendMessage(content);
  });

  els.promptInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      els.composer.requestSubmit();
    }
  });

  (async function boot() {
    renderEmpty();
    await refreshHealth();
    await refreshSessions();
    if (state.currentId) {
      try {
        await selectSession(state.currentId);
      } catch {
        state.currentId = "";
        renderEmpty();
      }
    }
    setInterval(refreshHealth, 15000);
  })();
})();

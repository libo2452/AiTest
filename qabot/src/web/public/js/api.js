(function initApi(global) {
  async function request(url, options = {}) {
    const response = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || `request failed: ${response.status}`);
    }
    return data;
  }

  async function readSse(response, onEvent) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() ?? "";
      for (const chunk of chunks) {
        const line = chunk
          .split("\n")
          .filter((item) => item.startsWith("data:"))
          .map((item) => item.slice(5).trim())
          .join("");
        if (!line) continue;
        onEvent(JSON.parse(line));
      }
    }
  }

  global.qabotApi = {
    health: () => request("/api/health"),
    listSessions: () => request("/api/sessions"),
    createSession: (title) => request("/api/sessions", { method: "POST", body: JSON.stringify({ title }) }),
    getSession: (id) => request(`/api/sessions/${id}`),
    updateSession: (id, patch) => request(`/api/sessions/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
    deleteSession: (id) => request(`/api/sessions/${id}`, { method: "DELETE" }),
    async sendChat(sessionId, content, onEvent) {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, content }),
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "SSE 连接失败");
      }
      await readSse(response, onEvent);
    },
  };
})(window);

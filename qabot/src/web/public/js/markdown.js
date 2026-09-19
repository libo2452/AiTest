(function initMarkdown(global) {
  const markedLib = global.marked;
  const purify = global.DOMPurify;
  const hljs = global.hljs;

  if (markedLib?.setOptions) {
    markedLib.setOptions({ gfm: true, breaks: true });
  }

  global.renderMarkdown = function renderMarkdown(text) {
    const html = markedLib?.parse ? markedLib.parse(text || "") : text;
    const clean = purify?.sanitize ? purify.sanitize(html) : html;
    if (!hljs || typeof document === "undefined") return clean;
    const wrap = document.createElement("div");
    wrap.innerHTML = clean;
    wrap.querySelectorAll("pre code").forEach((block) => {
      hljs.highlightElement(block);
    });
    return wrap.innerHTML;
  };
})(window);

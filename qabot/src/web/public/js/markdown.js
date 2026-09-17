(function initMarkdown(global) {
  const markedLib = global.marked;
  const purify = global.DOMPurify;
  const hljs = global.hljs;

  if (markedLib?.setOptions) {
    markedLib.setOptions({
      gfm: true,
      breaks: true,
      highlight(code, lang) {
        if (!hljs) return code;
        if (lang && hljs.getLanguage(lang)) {
          return hljs.highlight(code, { language: lang }).value;
        }
        return hljs.highlightAuto(code).value;
      },
    });
  }

  global.renderMarkdown = function renderMarkdown(text) {
    const html = markedLib?.parse ? markedLib.parse(text || "") : text;
    return purify?.sanitize ? purify.sanitize(html) : html;
  };
})(window);

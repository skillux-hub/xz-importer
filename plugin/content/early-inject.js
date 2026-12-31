(function () {
  // document_start：尽量注入网络钩子；CSP 拦截时由 background MAIN scripting 兜底
  function inject(file) {
    try {
      const s = document.createElement("script");
      s.src = chrome.runtime.getURL(file);
      s.async = false;
      (document.documentElement || document.head || document.body).appendChild(s);
      s.onload = () => s.remove();
    } catch {
      // ignore
    }
  }
  inject("content/network-hook.js");
})();

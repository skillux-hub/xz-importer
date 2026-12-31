(function () {
  // 尽早挂钩，截获 AliExpress/1688 PDP 接口里的库存价格
  if (window.__MALLSYNC_NET_HOOKED__) return;
  window.__MALLSYNC_NET_HOOKED__ = true;
  window.__MALLSYNC_PDP_CACHE__ = window.__MALLSYNC_PDP_CACHE__ || null;

  function looksLikePdp(url, text) {
    const u = String(url || "");
    const t = String(text || "");
    return (
      /pdp\.pc\.query|pdp\.query|product\.detail|skuModule|availQuantity|canBookCount|skuPriceList/i.test(
        u + t.slice(0, 2000)
      )
    );
  }

  function tryStore(url, text) {
    if (!text || text.length < 20) return;
    if (!looksLikePdp(url, text)) return;
    try {
      const json = JSON.parse(text);
      const data =
        json?.data?.data ||
        json?.data?.result ||
        json?.data ||
        json?.result ||
        json;
      if (!data || typeof data !== "object") return;
      window.__MALLSYNC_PDP_CACHE__ = {
        url: String(url || ""),
        capturedAt: Date.now(),
        data,
        rawType: "json",
      };
      window.postMessage(
        {
          source: "mallsync-page-inject",
          channel: "MALLSYNC_PAGE_DATA",
          requestId: "net-cache",
          payload: { cached: true },
        },
        "*"
      );
    } catch {
      // 非 JSON 忽略
    }
  }

  const rawFetch = window.fetch;
  if (typeof rawFetch === "function") {
    window.fetch = async function (...args) {
      const res = await rawFetch.apply(this, args);
      try {
        const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
        const clone = res.clone();
        clone.text().then((text) => tryStore(url, text)).catch(() => {});
      } catch {
        // ignore
      }
      return res;
    };
  }

  const rawOpen = XMLHttpRequest.prototype.open;
  const rawSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__mallsync_url = url;
    return rawOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener("load", function () {
      try {
        tryStore(this.__mallsync_url, this.responseText);
      } catch {
        // ignore
      }
    });
    return rawSend.apply(this, args);
  };
})();

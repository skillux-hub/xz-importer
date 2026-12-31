(function (root) {
  const CHANNEL = "MALLSYNC_PAGE_DATA";
  let injected = false;
  const pending = new Map();

  function injectPageScript() {
    if (injected) return;
    injected = true;
    // 兜底：仍尝试 script 注入；主路径改走 background MAIN 世界
    try {
      const script = document.createElement("script");
      script.src = chrome.runtime.getURL("content/page-inject.js");
      script.async = false;
      script.onload = () => script.remove();
      (document.head || document.documentElement).appendChild(script);
    } catch {
      // CSP 可能拦截
    }
  }

  /** 通过 service worker 在 MAIN 世界执行 mtop 采集（不受页面 CSP 限制） */
  async function requestViaMainWorld(productId, action = "byId") {
    try {
      const res = await chrome.runtime.sendMessage({
        type: "MAIN_COLLECT_PRODUCT",
        productId,
        action,
      });
      if (res?.ok && res.data) return res.data;
      return res?.data || null;
    } catch {
      return null;
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "mallsync-page-inject") return;
    if (data.channel !== CHANNEL) return;
    const req = pending.get(data.requestId);
    if (req) {
      pending.delete(data.requestId);
      clearTimeout(req.timer);
      req.resolve(data.payload || null);
    }
  });

  async function requestPageData(timeoutMs = 2500) {
    const main = await requestViaMainWorld("", "page");
    if (main && (main.title || main.stock != null || main.skus?.length)) return main;

    injectPageScript();
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve(null);
      }, timeoutMs);
      pending.set(requestId, { resolve, timer });
      window.postMessage(
        { source: "mallsync-bridge", channel: CHANNEL, requestId, action: "extract" },
        "*"
      );
    });
  }

  /** 当前页内调用平台 PDP 接口（不新开窗口；优先 MAIN scripting） */
  async function requestProductById(productId, platform, timeoutMs = 10000) {
    const main = await requestViaMainWorld(productId, "byId");
    if (main && !main.error && (main.stock != null || main.skus?.length || main.title)) {
      return main;
    }

    injectPageScript();
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve(main || null);
      }, timeoutMs);
      pending.set(requestId, {
        resolve: (payload) => resolve(payload || main || null),
        timer,
      });
      window.postMessage(
        {
          source: "mallsync-bridge",
          channel: CHANNEL,
          requestId,
          action: "fetchProduct",
          productId,
          platform,
        },
        "*"
      );
    });
  }

  function parsePrice(raw) {
    if (raw == null || raw === "") return null;
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    const cleaned = String(raw)
      .replace(/[^\d.,\-]/g, "")
      .replace(/,(?=\d{3}(?:\D|$))/g, "")
      .replace(",", ".");
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function parseUnitPrice(raw) {
    if (raw == null || raw === "") return null;
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    const nums = [...String(raw).replace(/,/g, "").matchAll(/(\d+(?:\.\d+)?)/g)]
      .map((match) => Number(match[1]))
      .filter((num) => Number.isFinite(num));
    if (!nums.length) return parsePrice(raw);
    return Math.max(...nums);
  }

  function parseEmbeddedFromHtml(html, platformHint) {
    if (!html) return null;
    const patterns = [
      /data:\s*(\{[\s\S]*?\}),\s*csrfToken/,
      /window\.runParams\s*=\s*(\{[\s\S]*?\});/,
      /window\.__INIT_DATA__?\s*=\s*(\{[\s\S]*?\});/,
      /iDetailData\s*=\s*(\{[\s\S]*?\});/,
    ];
    for (const re of patterns) {
      const m = html.match(re);
      if (!m?.[1]) continue;
      try {
        const obj = JSON.parse(m[1]);
        return normalizeLooseData(obj, platformHint);
      } catch {
        // continue
      }
    }

    // 粗提取价格库存
    const price =
      parsePrice((html.match(/"availQuantity"\s*:\s*\d+[\s\S]{0,80}"skuActivityAmount"\s*:\s*\{[^}]*"value"\s*:\s*"?(?<p>[\d.]+)/) || {}).groups?.p) ||
      parsePrice((html.match(/"minAmount"\s*:\s*\{[^}]*"value"\s*:\s*"?(?<p>[\d.]+)/) || {}).groups?.p) ||
      parsePrice((html.match(/og:price:amount["'][^>]*content=["'](?<p>[^"']+)/i) || {}).groups?.p);

    const stocks = [...html.matchAll(/"availQuantity"\s*:\s*(?<s>\d+)/g)].map((x) =>
      Number(x.groups.s)
    );
    const canBook = [...html.matchAll(/"canBookCount"\s*:\s*(?<s>\d+)/g)].map((x) =>
      Number(x.groups.s)
    );
    const allStock = [...stocks, ...canBook];
    const stock = allStock.length ? allStock.reduce((a, b) => a + b, 0) : null;

    const title =
      (html.match(/og:title["'][^>]*content=["']([^"']+)/i) || [])[1] ||
      (html.match(/"subject"\s*:\s*"([^"]+)"/) || [])[1] ||
      "";

    if (!title && price == null && stock == null) return null;
    return {
      title: title ? decodeHtml(title) : "",
      price,
      stock,
      currency: /1688\.com/.test(html) ? "CNY" : undefined,
      images: [
        (html.match(/og:image["'][^>]*content=["']([^"']+)/i) || [])[1],
      ].filter(Boolean),
      skus: [],
      source: "html_regex",
    };
  }

  function normalizeLooseData(obj, platformHint) {
    const data = obj?.data || obj;
    if (!data) return null;
    // 交给 page-inject 同构逻辑太重，这里只做浅层兼容
    if (data.skuModule || data.titleModule || data.priceModule) {
      return {
        _rawModules: true,
        title: data.titleModule?.subject || "",
        productId: String(data.actionModule?.productId || ""),
        price:
          parsePrice(data.priceModule?.minAmount?.value) ||
          parsePrice(data.priceModule?.formatedActivityPrice),
        currency: data.currencyModule?.currencyCode || "USD",
        images: data.imageModule?.imagePathList || [],
        stock: Array.isArray(data.skuModule?.skuPriceList)
          ? data.skuModule.skuPriceList.reduce((sum, row) => {
              const n = Number(row?.skuVal?.availQuantity);
              return sum + (Number.isFinite(n) ? n : 0);
            }, 0)
          : null,
        skus: (data.skuModule?.skuPriceList || []).map((row, i) => ({
          sku: String(row.skuId || `sku_${i + 1}`),
          name: row.skuPropIds || `SKU ${i + 1}`,
          price:
            parsePrice(row.skuVal?.skuActivityAmount?.value) ||
            parsePrice(row.skuVal?.skuAmount?.value),
          stock: Number(row.skuVal?.availQuantity),
        })),
        platform: platformHint || "aliexpress",
        source: "html_runParams",
      };
    }
    return null;
  }

  function decodeHtml(str) {
    return String(str)
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");
  }

  async function enrichFromProductUrl(url, platformHint) {
    try {
      const response = await fetch(url, {
        credentials: "include",
        headers: { Accept: "text/html" },
      });
      if (!response.ok) return null;
      const html = await response.text();
      return parseEmbeddedFromHtml(html, platformHint);
    } catch {
      return null;
    }
  }

  root.MallSyncPageBridge = {
    requestPageData,
    requestProductById,
    enrichFromProductUrl,
    parseEmbeddedFromHtml,
    parsePrice,
    parseUnitPrice,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);

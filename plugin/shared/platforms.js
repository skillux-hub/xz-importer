(function (root) {
  const PLATFORMS = {
    aliexpress: {
      id: "aliexpress",
      name: "AliExpress",
      hostPattern: /(^|\.)aliexpress\.(com|us|ru)$/i,
      productPath: /\/(item|i|store\/product)\//i,
    },
    alibaba: {
      id: "alibaba",
      name: "Alibaba",
      hostPattern: /(^|\.)alibaba\.com$/i,
      productPath: /\/(product|product-detail)\//i,
    },
    "1688": {
      id: "1688",
      name: "1688",
      hostPattern: /(^|\.)1688\.com$/i,
      productPath: /\/(offer|offer\/)/i,
    },
  };

  function detectPlatform(urlString = location.href) {
    let url;
    try {
      url = new URL(urlString);
    } catch {
      return null;
    }

    for (const platform of Object.values(PLATFORMS)) {
      if (platform.hostPattern.test(url.hostname)) {
        return {
          ...platform,
          isProductPage: platform.productPath.test(url.pathname + url.search),
          url: urlString,
        };
      }
    }
    return null;
  }

  function extractProductId(platformId, urlString = location.href) {
    const href = String(urlString || "");

    if (platformId === "aliexpress") {
      // 常规详情、广告/SSR/欢迎礼包页里常见的 productIds / x_object_id
      const m =
        href.match(/\/item\/(\d{6,})/i) ||
        href.match(/\/i\/(\d{6,})/i) ||
        href.match(/[?&]productIds?=(\d{6,})/i) ||
        href.match(/[?&]product_id=(\d{6,})/i) ||
        href.match(/x_object_id[=:%](\d{6,})/i) ||
        href.match(/[?&]itemId=(\d{6,})/i);
      return m ? m[1] : "";
    }

    if (platformId === "alibaba") {
      const m =
        href.match(/_(\d+)\.html/i) ||
        href.match(/\/product-detail\/[^/]*?(\d{6,})/i) ||
        href.match(/[?&]productId=(\d+)/i);
      return m ? m[1] : "";
    }

    if (platformId === "1688") {
      const m =
        href.match(/\/offer\/(\d+)\.html/i) ||
        href.match(/offerId[=:](\d+)/i) ||
        href.match(/\/offer\/(\d+)/i);
      return m ? m[1] : "";
    }

    return "";
  }

  root.MallSyncPlatforms = {
    PLATFORMS,
    detectPlatform,
    extractProductId,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);

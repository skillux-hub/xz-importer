/**
 * 在页面 MAIN 世界执行的采集逻辑（由 background chrome.scripting 注入，绕过 CSP）
 * 返回可序列化的商品对象
 */
export function buildMainWorldCollectorSource() {
  // 作为字符串注入，避免模块依赖
  return `(() => {
    if (window.__MALLSYNC_COLLECTOR__) return window.__MALLSYNC_COLLECTOR__;

    function dig(node, ...path) {
      let cur = node;
      for (const key of path) {
        if (cur == null) return undefined;
        cur = cur[key];
      }
      return cur;
    }
    function num(v) {
      if (v == null || v === "") return null;
      if (typeof v === "number" && Number.isFinite(v)) return v;
      const n = Number.parseFloat(String(v).replace(/[^\\d.-]/g, ""));
      return Number.isFinite(n) ? n : null;
    }
    function unique(arr) {
      return [...new Set((arr || []).filter(Boolean))];
    }

    function md5cycle(x, k) {
      let [a, b, c, d] = x;
      function add32(a, b) { return (a + b) & 0xffffffff; }
      function cmn(q, a, b, x, s, t) { a = add32(add32(a, q), add32(x, t)); return add32((a << s) | (a >>> (32 - s)), b); }
      function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
      function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
      function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
      function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }
      a = ff(a, b, c, d, k[0], 7, -680876936); d = ff(d, a, b, c, k[1], 12, -389564586);
      c = ff(c, d, a, b, k[2], 17, 606105819); b = ff(b, c, d, a, k[3], 22, -1044525330);
      a = ff(a, b, c, d, k[4], 7, -176418897); d = ff(d, a, b, c, k[5], 12, 1200080426);
      c = ff(c, d, a, b, k[6], 17, -1473231341); b = ff(b, c, d, a, k[7], 22, -45705983);
      a = ff(a, b, c, d, k[8], 7, 1770035416); d = ff(d, a, b, c, k[9], 12, -1958414417);
      c = ff(c, d, a, b, k[10], 17, -42063); b = ff(b, c, d, a, k[11], 22, -1990404162);
      a = ff(a, b, c, d, k[12], 7, 1804603682); d = ff(d, a, b, c, k[13], 12, -40341101);
      c = ff(c, d, a, b, k[14], 17, -1502002290); b = ff(b, c, d, a, k[15], 22, 1236535329);
      a = gg(a, b, c, d, k[1], 5, -165796510); d = gg(d, a, b, c, k[6], 9, -1069501632);
      c = gg(c, d, a, b, k[11], 14, 643717713); b = gg(b, c, d, a, k[0], 20, -373897302);
      a = gg(a, b, c, d, k[5], 5, -701558691); d = gg(d, a, b, c, k[10], 9, 38016083);
      c = gg(c, d, a, b, k[15], 14, -660478335); b = gg(b, c, d, a, k[4], 20, -405537848);
      a = gg(a, b, c, d, k[9], 5, 568446438); d = gg(d, a, b, c, k[14], 9, -1019803690);
      c = gg(c, d, a, b, k[3], 14, -187363961); b = gg(b, c, d, a, k[8], 20, 1163531501);
      a = gg(a, b, c, d, k[13], 5, -1444681467); d = gg(d, a, b, c, k[2], 9, -51403784);
      c = gg(c, d, a, b, k[7], 14, 1735328473); b = gg(b, c, d, a, k[12], 20, -1926607734);
      a = hh(a, b, c, d, k[5], 4, -378558); d = hh(d, a, b, c, k[8], 11, -2022574463);
      c = hh(c, d, a, b, k[11], 16, 1839030562); b = hh(b, c, d, a, k[14], 23, -35309556);
      a = hh(a, b, c, d, k[1], 4, -1530992060); d = hh(d, a, b, c, k[4], 11, 1272893353);
      c = hh(c, d, a, b, k[7], 16, -155497632); b = hh(b, c, d, a, k[10], 23, -1094730640);
      a = hh(a, b, c, d, k[13], 4, 681279174); d = hh(d, a, b, c, k[0], 11, -358537222);
      c = hh(c, d, a, b, k[3], 16, -722521979); b = hh(b, c, d, a, k[6], 23, 76029189);
      a = hh(a, b, c, d, k[9], 4, -640364487); d = hh(d, a, b, c, k[12], 11, -421815835);
      c = hh(c, d, a, b, k[15], 16, 530742520); b = hh(b, c, d, a, k[2], 23, -995338651);
      a = ii(a, b, c, d, k[0], 6, -198630844); d = ii(d, a, b, c, k[7], 10, 1126891415);
      c = ii(c, d, a, b, k[14], 15, -1416354905); b = ii(b, c, d, a, k[5], 21, -57434055);
      a = ii(a, b, c, d, k[12], 6, 1700485571); d = ii(d, a, b, c, k[3], 10, -1894986606);
      c = ii(c, d, a, b, k[10], 15, -1051523); b = ii(b, c, d, a, k[1], 21, -2054922799);
      a = ii(a, b, c, d, k[8], 6, 1873313359); d = ii(d, a, b, c, k[15], 10, -30611744);
      c = ii(c, d, a, b, k[6], 15, -1560198380); b = ii(b, c, d, a, k[13], 21, 1309151649);
      a = ii(a, b, c, d, k[4], 6, -145523070); d = ii(d, a, b, c, k[11], 10, -1120210379);
      c = ii(c, d, a, b, k[2], 15, 718787259); b = ii(b, c, d, a, k[9], 21, -343485551);
      x[0] = add32(a, x[0]); x[1] = add32(b, x[1]); x[2] = add32(c, x[2]); x[3] = add32(d, x[3]);
    }
    function md51(s) {
      const n = s.length; const state = [1732584193, -271733879, -1732584194, 271733878]; let i;
      function md5blk(s) {
        const md5blks = [];
        for (let i = 0; i < 64; i += 4) {
          md5blks[i >> 2] = s.charCodeAt(i) + (s.charCodeAt(i + 1) << 8) + (s.charCodeAt(i + 2) << 16) + (s.charCodeAt(i + 3) << 24);
        }
        return md5blks;
      }
      for (i = 64; i <= n; i += 64) md5cycle(state, md5blk(s.substring(i - 64, i)));
      s = s.substring(i - 64); const tail = new Array(16).fill(0);
      for (i = 0; i < s.length; i++) tail[i >> 2] |= s.charCodeAt(i) << ((i % 4) << 3);
      tail[i >> 2] |= 0x80 << ((i % 4) << 3);
      if (i > 55) { md5cycle(state, tail); for (i = 0; i < 16; i++) tail[i] = 0; }
      tail[14] = n * 8; md5cycle(state, tail); return state;
    }
    function md5(s) {
      const hex_chr = "0123456789abcdef".split("");
      function rhex(n) { let s = ""; for (let j = 0; j < 4; j++) s += hex_chr[(n >> (j * 8 + 4)) & 0x0f] + hex_chr[(n >> (j * 8)) & 0x0f]; return s; }
      const x = md51(unescape(encodeURIComponent(s)));
      for (let i = 0; i < x.length; i++) x[i] = rhex(x[i]);
      return x.join("");
    }

    function deepStock(obj) {
      let found = false, sum = 0, total = null;
      const walk = (node, d) => {
        if (!node || d > 10) return;
        if (Array.isArray(node)) return node.forEach((x) => walk(x, d + 1));
        if (typeof node !== "object") return;
        for (const [k, v] of Object.entries(node)) {
          if (/maxBuyCount|currentCount|hintText/i.test(k)) continue;
          if (/totalAvailableInventory/i.test(k) && (typeof v === "number" || /^\\d+$/.test(String(v)))) {
            total = Number(v); found = true;
          } else if (/^(availQuantity|canBookCount|skuStock|sellableQuantity)$/i.test(k) && (typeof v === "number" || /^\\d+$/.test(String(v)))) {
            const n = Number(v);
            if (Number.isFinite(n) && n >= 0 && n < 1e9) { found = true; sum += n; }
          } else if (v && typeof v === "object") walk(v, d + 1);
        }
      };
      walk(obj, 0);
      return { found, sum, total };
    }

    function parseAE(data) {
      if (!data || typeof data !== "object") return null;
      const productId = dig(data, "actionModule", "productId") || dig(data, "productInfoComponent", "id") || dig(data, "priceComponent", "productId");
      const title = dig(data, "titleModule", "subject") || dig(data, "productInfoComponent", "subject") || dig(data, "titleComponent", "subject");
      const currency = dig(data, "currencyModule", "currencyCode") || dig(data, "priceModule", "currencyCode") || "USD";
      const price = num(dig(data, "priceModule", "minAmount", "value")) || num(dig(data, "priceModule", "formatedActivityPrice")) || num(dig(data, "priceComponent", "discountPrice"));
      const images = unique([...(dig(data, "imageModule", "imagePathList") || []), ...(dig(data, "imageModule", "summImagePathList") || [])]);
      const totalInventory = num(dig(data, "quantityModule", "totalAvailableInventory")) ?? num(dig(data, "quantity", "totalAvailableInventory")) ?? num(dig(data, "inventoryComponent", "totalAvailableInventory"));
      const skuPriceList = dig(data, "skuModule", "skuPriceList") || [];
      const propList = dig(data, "skuModule", "productSKUPropertyList") || [];
      const propNameMap = {};
      (propList || []).forEach((group) => {
        (group.skuPropertyValues || []).forEach((val) => {
          propNameMap[String(val.propertyValueId)] = ((group.skuPropertyName || "") + ": " + (val.propertyValueDisplayName || val.propertyValueName || "")).trim();
        });
      });
      const skus = [];
      let stockSum = 0, hasStock = false;
      (skuPriceList || []).forEach((row, i) => {
        const skuVal = row.skuVal || row;
        const avail = num(skuVal.availQuantity) ?? num(skuVal.inventory) ?? num(skuVal.skuStock);
        if (avail != null) { hasStock = true; stockSum += avail; }
        const propIds = String(row.skuPropIds || "").split(/[,;]/).filter(Boolean);
        const name = propIds.map((id) => propNameMap[id] || id).filter(Boolean).join(" / ") || ("SKU " + (i + 1));
        skus.push({
          sku: String(row.skuId || ("sku_" + (i + 1))),
          name: String(name).slice(0, 200),
          price: num(skuVal.skuActivityAmount && skuVal.skuActivityAmount.value) || num(skuVal.skuAmount && skuVal.skuAmount.value) || price,
          stock: avail,
        });
      });
      const storeName = dig(data, "storeModule", "storeName");
      const storeId = dig(data, "storeModule", "storeNum");
      const orders = dig(data, "titleModule", "formatTradeCount") || dig(data, "titleModule", "tradeCount");
      const rating = num(dig(data, "titleModule", "feedbackRating", "averageStar"));
      const specs = [];
      (dig(data, "specsModule", "props") || []).forEach((p) => {
        if (p.attrName && p.attrValue) specs.push({ name: p.attrName, value: p.attrValue });
      });
      return {
        platform: "aliexpress",
        productId: productId != null ? String(productId) : "",
        title: title || "",
        price,
        currency,
        stock: totalInventory != null ? totalInventory : (hasStock ? stockSum : null),
        images,
        description: dig(data, "descriptionModule", "descriptionUrl") || "",
        skus,
        store: storeName ? { name: storeName, id: storeId != null ? String(storeId) : "" } : null,
        orders: orders != null ? String(orders) : "",
        rating,
        specs,
        source: "main_world",
      };
    }

    function getToken() {
      const m = document.cookie.match(/(?:^|;\\s*)_m_h5_tk=([^;]+)/);
      return m ? decodeURIComponent(m[1]).split("_")[0] : "";
    }
    function detectCurrency() {
      const m = document.cookie.match(/aep_usuc_f=([^;]+)/);
      if (!m) return "USD";
      const c = decodeURIComponent(m[1]).match(/c_tp=([A-Z]{3})/i);
      return c ? c[1].toUpperCase() : "USD";
    }
    function detectCountry() {
      const m = document.cookie.match(/aep_usuc_f=([^;]+)/);
      if (!m) return "US";
      const c = decodeURIComponent(m[1]).match(/region=([A-Z]{2})/i);
      return c ? c[1].toUpperCase() : "US";
    }

    async function mtopPdp(productId) {
      const APP_KEY = "12574478";
      const API = "mtop.aliexpress.pdp.pc.query";
      const VER = "1.0";
      const acs = /aliexpress\\.us/i.test(location.hostname) ? "https://acs.aliexpress.us" : "https://acs.aliexpress.com";
      const dataObj = {
        productId: String(productId),
        _lang: (document.documentElement.lang || "en_US").replace("-", "_"),
        _currency: detectCurrency(),
        country: detectCountry(),
        province: "", city: "", channel: "", pdp_ext_f: "{}", sourceType: "", clientType: "pc",
      };
      const data = JSON.stringify(dataObj);
      const once = async () => {
        const token = getToken();
        const t = String(Date.now());
        const sign = md5(token + "&" + t + "&" + APP_KEY + "&" + data);
        const params = new URLSearchParams({
          jsv: "2.5.1", appKey: APP_KEY, t, sign, api: API, v: VER,
          type: "originaljson", dataType: "json", data,
        });
        const res = await fetch(acs + "/h5/" + API + "/" + VER + "/?" + params.toString(), {
          method: "GET", credentials: "include",
          headers: { Accept: "application/json" },
        });
        return res.json();
      };
      let json = await once();
      const ret = String((json && json.ret && json.ret[0]) || json.ret || "");
      if (/TOKEN|FAIL_SYS/i.test(ret)) {
        await new Promise((r) => setTimeout(r, 250));
        json = await once();
      }
      return json;
    }

    async function collectByProductId(productId) {
      const id = String(productId || "").trim();
      if (!id) return { error: "no productId" };
      try {
        const json = await mtopPdp(id);
        const data = (json && json.data && (json.data.data || json.data.result || json.data)) || null;
        if (!data) {
          return { error: String((json && json.ret && json.ret[0]) || "pdp empty"), ret: json && json.ret };
        }
        window.__MALLSYNC_PDP_CACHE__ = { capturedAt: Date.now(), data, rawType: "mtop" };
        let parsed = parseAE(data);
        if (parsed && parsed.stock == null) {
          const ds = deepStock(data);
          if (ds.found) parsed.stock = ds.total != null ? ds.total : ds.sum;
        }
        if (parsed) {
          parsed.productId = parsed.productId || id;
          parsed.sourceUrl = location.href;
          parsed.source = "mtop_main_world";
        }
        return parsed || { error: "parse failed" };
      } catch (err) {
        return { error: String(err && err.message || err) };
      }
    }

    function collectFromPage() {
      const cache = window.__MALLSYNC_PDP_CACHE__ && window.__MALLSYNC_PDP_CACHE__.data;
      const candidates = [cache, window.runParams && window.runParams.data, window.runParams, window.__INIT_DATA__];
      for (const c of candidates) {
        if (!c) continue;
        const parsed = parseAE(c.data || c);
        if (parsed && (parsed.title || parsed.productId || (parsed.skus && parsed.skus.length))) {
          if (parsed.stock == null) {
            const ds = deepStock(c);
            if (ds.found) parsed.stock = ds.total != null ? ds.total : ds.sum;
          }
          parsed.sourceUrl = location.href;
          return parsed;
        }
        const ds = deepStock(c);
        if (ds.found) {
          return {
            platform: "aliexpress",
            productId: String(dig(c, "actionModule", "productId") || dig(c, "productId") || ""),
            title: dig(c, "titleModule", "subject") || document.querySelector("h1") && document.querySelector("h1").textContent.trim() || "",
            price: num(dig(c, "priceModule", "minAmount", "value")),
            currency: dig(c, "currencyModule", "currencyCode") || "USD",
            stock: ds.total != null ? ds.total : ds.sum,
            images: dig(c, "imageModule", "imagePathList") || [],
            skus: [],
            sourceUrl: location.href,
            source: "page_cache",
          };
        }
      }
      return null;
    }

    window.__MALLSYNC_COLLECTOR__ = { collectByProductId, collectFromPage, parseAE, deepStock };
    return window.__MALLSYNC_COLLECTOR__;
  })()`;
}

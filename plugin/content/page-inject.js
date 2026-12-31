(function () {
  const CHANNEL = "MALLSYNC_PAGE_DATA";

  // ---- MD5 (mtop 签名) ----
  function md5cycle(x, k) {
    let [a, b, c, d] = x;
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
  function cmn(q, a, b, x, s, t) { a = add32(add32(a, q), add32(x, t)); return add32((a << s) | (a >>> (32 - s)), b); }
  function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
  function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
  function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
  function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }
  function md51(s) {
    const n = s.length; const state = [1732584193, -271733879, -1732584194, 271733878]; let i;
    for (i = 64; i <= n; i += 64) md5cycle(state, md5blk(s.substring(i - 64, i)));
    s = s.substring(i - 64); const tail = new Array(16).fill(0);
    for (i = 0; i < s.length; i++) tail[i >> 2] |= s.charCodeAt(i) << ((i % 4) << 3);
    tail[i >> 2] |= 0x80 << ((i % 4) << 3);
    if (i > 55) { md5cycle(state, tail); for (i = 0; i < 16; i++) tail[i] = 0; }
    tail[14] = n * 8; md5cycle(state, tail); return state;
  }
  function md5blk(s) {
    const md5blks = [];
    for (let i = 0; i < 64; i += 4) {
      md5blks[i >> 2] = s.charCodeAt(i) + (s.charCodeAt(i + 1) << 8) + (s.charCodeAt(i + 2) << 16) + (s.charCodeAt(i + 3) << 24);
    }
    return md5blks;
  }
  const hex_chr = "0123456789abcdef".split("");
  function rhex(n) { let s = ""; for (let j = 0; j < 4; j++) s += hex_chr[(n >> (j * 8 + 4)) & 0x0f] + hex_chr[(n >> (j * 8)) & 0x0f]; return s; }
  function hex(x) { for (let i = 0; i < x.length; i++) x[i] = rhex(x[i]); return x.join(""); }
  function add32(a, b) { return (a + b) & 0xffffffff; }
  function md5(s) { return hex(md51(unescape(encodeURIComponent(s)))); }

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
    const n = Number.parseFloat(String(v).replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : null;
  }

  function unitPrice(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "object") {
      return unitPrice(v.price ?? v.value ?? v.max ?? v.min ?? v.dollarPrice);
    }
    const nums = [...String(v).replace(/,/g, "").matchAll(/(\d+(?:\.\d+)?)/g)]
      .map((match) => Number(match[1]))
      .filter((n) => Number.isFinite(n));
    if (!nums.length) return num(v);
    return Math.max(...nums);
  }

  function unitPriceFromLadders(ladders) {
    if (!Array.isArray(ladders) || !ladders.length) return null;
    const rows = ladders
      .map((row) => {
        if (row == null) return null;
        if (typeof row !== "object") {
          const price = unitPrice(row);
          return price == null ? null : { price, min: 1, max: -1 };
        }
        const price = unitPrice(row.price ?? row.value ?? row.unitPrice);
        if (price == null) return null;
        const min = Number(row.min ?? row.quantityMin ?? row.beginAmount ?? row.startQuantity ?? 1);
        const maxRaw = row.max ?? row.quantityMax;
        const max = maxRaw == null || maxRaw === "" ? -1 : Number(maxRaw);
        return {
          price,
          min: Number.isFinite(min) ? min : 1,
          max: Number.isFinite(max) ? max : -1,
        };
      })
      .filter(Boolean);
    if (!rows.length) return null;
    const one = rows.find((tier) => 1 >= tier.min && (tier.max < 0 || 1 <= tier.max));
    if (one) return one.price;
    rows.sort((a, b) => a.min - b.min);
    return rows[0].price;
  }

  function unique(arr) {
    return [...new Set((arr || []).filter(Boolean))];
  }

  function parseAliExpressFromRunParams(data) {
    if (!data || typeof data !== "object") return null;

    const productId =
      dig(data, "actionModule", "productId") ||
      dig(data, "productInfoComponent", "id") ||
      dig(data, "priceComponent", "productId");

    const title =
      dig(data, "titleModule", "subject") ||
      dig(data, "productInfoComponent", "subject") ||
      dig(data, "titleComponent", "subject");

    const currency =
      dig(data, "currencyModule", "currencyCode") ||
      dig(data, "priceModule", "currencyCode") ||
      dig(data, "priceComponent", "currency") ||
      "USD";

    const price =
      num(dig(data, "priceModule", "minAmount", "value")) ||
      num(dig(data, "priceModule", "maxAmount", "value")) ||
      num(dig(data, "priceModule", "formatedActivityPrice")) ||
      num(dig(data, "priceModule", "formatedPrice")) ||
      num(dig(data, "priceComponent", "discountPrice")) ||
      num(dig(data, "priceComponent", "origPrice"));

    const images = unique([
      ...(dig(data, "imageModule", "imagePathList") || []),
      ...(dig(data, "imageModule", "summImagePathList") || []),
      dig(data, "imageComponent", "imagePath"),
    ]);

    const skuPriceList =
      dig(data, "skuModule", "skuPriceList") ||
      dig(data, "skuComponent", "productSKUPropertyList") ||
      [];

    const propList =
      dig(data, "skuModule", "productSKUPropertyList") ||
      dig(data, "skuComponent", "productSKUPropertyList") ||
      [];

    const propNameMap = {};
    (propList || []).forEach((group) => {
      (group.skuPropertyValues || []).forEach((val) => {
        propNameMap[String(val.propertyValueId)] =
          `${group.skuPropertyName || ""}: ${val.propertyValueDisplayName || val.propertyValueName || ""}`.trim();
      });
    });

    const totalInventory =
      num(dig(data, "quantityModule", "totalAvailableInventory")) ??
      num(dig(data, "quantity", "totalAvailableInventory")) ??
      num(dig(data, "inventoryComponent", "totalAvailableInventory")) ??
      num(dig(data, "productInfoComponent", "totalAvailableInventory"));

    const skus = [];
    let stockSum = 0;
    let hasStock = false;

    (Array.isArray(skuPriceList) ? skuPriceList : []).forEach((row, i) => {
      const skuVal = row.skuVal || row;
      const avail =
        num(skuVal.availQuantity) ??
        num(skuVal.inventory) ??
        num(skuVal.skuStock) ??
        num(row.availQuantity);
      if (avail != null) {
        hasStock = true;
        stockSum += avail;
      }
      const propIds = String(row.skuPropIds || row.skuAttr || "")
        .split(/[,;]/)
        .filter(Boolean);
      const name =
        propIds.map((id) => propNameMap[id] || id).filter(Boolean).join(" / ") ||
        row.skuAttr ||
        `SKU ${i + 1}`;
      const skuPrice =
        num(skuVal.skuActivityAmount?.value) ||
        num(skuVal.skuAmount?.value) ||
        num(skuVal.actSkuCalPrice) ||
        num(skuVal.skuCalPrice) ||
        price;

      skus.push({
        sku: String(row.skuId || row.sku_id || `sku_${i + 1}`),
        name: String(name).slice(0, 200),
        price: skuPrice,
        stock: avail,
        image: row.skuImg || propIds.map((id) => {
          for (const g of propList || []) {
            const hit = (g.skuPropertyValues || []).find(
              (v) => String(v.propertyValueId) === String(id)
            );
            if (hit?.skuPropertyImagePath) return hit.skuPropertyImagePath;
          }
          return null;
        }).find(Boolean) || null,
      });
    });

    const description =
      dig(data, "descriptionModule", "descriptionUrl") ||
      dig(data, "productPropComponent", "description") ||
      "";

    const storeName =
      dig(data, "storeModule", "storeName") ||
      dig(data, "sellerComponent", "storeName");
    const storeId =
      dig(data, "storeModule", "storeNum") ||
      dig(data, "sellerComponent", "storeNum");

    const orders =
      dig(data, "titleModule", "formatTradeCount") ||
      dig(data, "titleModule", "tradeCount") ||
      dig(data, "tradeComponent", "formatTradeCount");

    const rating =
      num(dig(data, "titleModule", "feedbackRating", "averageStar")) ||
      num(dig(data, "feedbackComponent", "averageStar"));

    const specs = [];
    const props =
      dig(data, "specsModule", "props") ||
      dig(data, "productPropComponent", "props") ||
      [];
    (Array.isArray(props) ? props : []).forEach((p) => {
      if (p.attrName && p.attrValue) {
        specs.push({ name: p.attrName, value: p.attrValue });
      }
    });

    return {
      platform: "aliexpress",
      productId: productId != null ? String(productId) : "",
      title: title || "",
      price,
      currency,
      stock: totalInventory != null ? totalInventory : hasStock ? stockSum : null,
      images,
      description: typeof description === "string" ? description : "",
      skus,
      store: storeName
        ? { name: storeName, id: storeId != null ? String(storeId) : "" }
        : null,
      orders: orders != null ? String(orders) : "",
      rating,
      specs,
      moq:
        num(dig(data, "quantityModule", "minOrder")) ||
        num(dig(data, "quantityModule", "minPurchaseAmount")) ||
        num(dig(data, "moq")),
      source: "runParams",
    };
  }

  function deepStock(obj, depth = 0) {
    if (!obj || depth > 10) return { found: false, sum: 0, total: null };
    let found = false;
    let sum = 0;
    let total = null;
    const walk = (node, d) => {
      if (!node || d > 10) return;
      if (Array.isArray(node)) {
        node.forEach((x) => walk(x, d + 1));
        return;
      }
      if (typeof node !== "object") return;
      for (const [k, v] of Object.entries(node)) {
        // 排除限购字段，避免把 maxBuyCount 误当成库存
        if (/maxBuyCount|currentCount|hintText/i.test(k)) continue;
        if (/totalAvailableInventory/i.test(k) && (typeof v === "number" || /^\d+$/.test(String(v)))) {
          total = Number(v);
          found = true;
        } else if (
          /^(availQuantity|canBookCount|skuStock|sellableQuantity)$/i.test(k) &&
          (typeof v === "number" || /^\d+$/.test(String(v)))
        ) {
          const n = Number(v);
          if (Number.isFinite(n) && n >= 0 && n < 1e9) {
            found = true;
            sum += n;
          }
        } else if (v && typeof v === "object") {
          walk(v, d + 1);
        }
      }
    };
    walk(obj, depth);
    return { found, sum, total };
  }

  function findAliExpressData() {
    const cache = window.__MALLSYNC_PDP_CACHE__?.data;
    const candidates = [
      cache,
      cache?.data,
      cache?.result,
      window.runParams?.data,
      window.runParams,
      window.__INIT_DATA__,
      window.__PRELOADED_STATE__,
      window.__AER_HEADER_DATA__,
    ];

    for (const c of candidates) {
      if (!c) continue;
      const parsed = parseAliExpressFromRunParams(c.data || c);
      if (parsed?.title || parsed?.productId || parsed?.skus?.length) {
        if (parsed.stock == null) {
          const ds = deepStock(c);
          if (ds.found) parsed.stock = ds.total != null ? ds.total : ds.sum;
        }
        parsed.source = parsed.source || (cache ? "pdp_cache" : "runParams");
        return parsed;
      }
      const ds = deepStock(c);
      if (ds.found) {
        return {
          platform: "aliexpress",
          productId: String(
            dig(c, "actionModule", "productId") || dig(c, "productId") || ""
          ),
          title:
            dig(c, "titleModule", "subject") ||
            dig(c, "subject") ||
            document.querySelector("h1")?.textContent?.trim() ||
            "",
          price:
            num(dig(c, "priceModule", "minAmount", "value")) ||
            num(dig(c, "price", "value")),
          currency: dig(c, "currencyModule", "currencyCode") || "USD",
          stock: ds.total != null ? ds.total : ds.sum,
          images: dig(c, "imageModule", "imagePathList") || [],
          skus: [],
          source: "pdp_deep_stock",
        };
      }
    }

    // 从 script 文本里抠 data: {...}, csrfToken
    const scripts = [...document.scripts].map((s) => s.textContent || "");
    const html = scripts.join("\n") + "\n" + document.documentElement.innerHTML;
    const patterns = [
      /data:\s*(\{[\s\S]*?\}),\s*csrfToken/,
      /window\.runParams\s*=\s*(\{[\s\S]*?\});/,
      /"skuModule"\s*:\s*(\{[\s\S]*?"skuPriceList"[\s\S]*?\})\s*,\s*"/,
    ];
    for (const re of patterns) {
      const m = html.match(re);
      if (!m) continue;
      try {
        let jsonText = m[1];
        if (!jsonText.trim().startsWith("{")) continue;
        const data = JSON.parse(jsonText);
        const parsed = parseAliExpressFromRunParams(
          data.data || data.skuModule ? data : data
        );
        if (parsed?.productId || parsed?.title) return parsed;
      } catch {
        // ignore
      }
    }
    return null;
  }

  function parse1688() {
    const init =
      window.__INIT_DATA ||
      window.__INIT_DATA__ ||
      window.context ||
      window.iDetailData ||
      null;

    let data = init;
    if (init?.globalData) data = init.globalData;
    if (init?.data) data = init.data;

    // iDetailData classic
    const skuMap = dig(data, "sku", "skuMap") || dig(window, "iDetailData", "sku", "skuMap") || {};
    const skuProps =
      dig(data, "sku", "skuProps") || dig(window, "iDetailData", "sku", "skuProps") || [];

    const title =
      dig(data, "tempModel", "offerTitle") ||
      dig(data, "subject") ||
      document.querySelector("h1")?.textContent?.trim() ||
      "";

    const offerId =
      dig(data, "tempModel", "offerId") ||
      dig(data, "offerId") ||
      (location.pathname.match(/\/offer\/(\d+)/) || [])[1] ||
      "";

    const price =
      unitPriceFromLadders(dig(data, "orderParamModel", "orderParam", "skuParam", "skuRangePrices")) ||
      unitPriceFromLadders(dig(data, "priceModel", "currentPrices")) ||
      unitPrice(dig(data, "tempModel", "priceInfo", "price")) ||
      unitPrice(dig(data, "refPrice"));

    const images = unique([
      ...(dig(data, "images") || []).map((x) => x.fullPathImageURI || x.imageURI || x),
      ...(dig(data, "tempModel", "offerImgList") || []),
    ]);

    const skus = [];
    let stockSum = 0;
    let hasStock = false;
    const mapEntries = Object.entries(skuMap || {});
    if (mapEntries.length) {
      mapEntries.forEach(([key, val], i) => {
        const stock =
          num(val.canBookCount) ?? num(val.stock) ?? num(val.saleCount);
        if (stock != null) {
          hasStock = true;
          stockSum += stock;
        }
        skus.push({
          sku: String(val.skuId || key || `sku_${i + 1}`),
          name: String(key).slice(0, 200),
          price: unitPrice(val.price) ?? price,
          stock,
        });
      });
    }

    return {
      platform: "1688",
      productId: String(offerId || ""),
      title,
      price,
      currency: "CNY",
      stock: hasStock ? stockSum : null,
      images,
      description: dig(data, "description") || "",
      skus,
      specs: (skuProps || []).map((p) => ({
        name: p.prop || p.name || "",
        value: (p.value || []).map((v) => v.name || v).join(", "),
      })),
      store: {
        name:
          dig(data, "tempModel", "companyName") ||
          dig(data, "seller", "loginId") ||
          document.querySelector('[class*="company-name"], .shop-company-name')?.textContent?.trim() ||
          "",
        id: String(dig(data, "tempModel", "sellerUserId") || dig(data, "sellerMemberId") || ""),
        url:
          dig(data, "tempModel", "winportUrl") ||
          document.querySelector('a[href*=".1688.com"]')?.href ||
          "",
        subdomain: "",
      },
      moq:
        num(dig(data, "tempModel", "offerBeginAmount")) ||
        num(dig(data, "orderParamModel", "orderParam", "beginNum")) ||
        num(dig(data, "beginAmount")),
      source: "1688_init",
    };
  }

  function structuredDescriptionToHtml(privateData) {
    if (!privateData || typeof privateData !== "object") return "";
    const sections = [
      ["", privateData.productDescription],
      ["Specification", privateData.specification],
      ["Packing", privateData.packingLogistics],
    ];
    const esc = (value) =>
      String(value || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const parts = [];
    for (const [title, section] of sections) {
      const details = Array.isArray(section?.details) ? section.details : [];
      if (!details.length) continue;
      if (title) parts.push(`<h3>${esc(title)}</h3>`);
      for (const item of details) {
        const type = String(item?.type || "");
        if (type === "text" && item.text) parts.push(`<p>${esc(item.text)}</p>`);
        else if ((type === "image" || type === "img") && (item.imageUrl || item.url || item.src)) {
          const src = item.imageUrl?.big || item.imageUrl?.normal || item.imageUrl || item.url || item.src;
          parts.push(`<p><img src="${esc(src)}" alt="" /></p>`);
        } else if (type === "qa") {
          if (item.question) parts.push(`<h4>${esc(item.question)}</h4>`);
          if (item.answer) parts.push(`<p>${esc(item.answer)}</p>`);
        }
      }
    }
    return parts.join("");
  }

  function stripSkippedDescriptionModules(html) {
    const raw = String(html || "");
    if (!raw || !/data-module-name/i.test(raw)) return raw;
    const wrap = document.createElement("div");
    wrap.innerHTML = raw;
    wrap.querySelectorAll("[data-module-name]").forEach((el) => {
      const name = el.getAttribute("data-module-name") || "";
      if (/^module_structure_desc(?:ption|ription)_(?:companyInfo|faqInfo)$/i.test(name)) {
        el.remove();
      }
    });
    wrap.querySelectorAll("h1,h2,h3,h4,h5,h6").forEach((heading) => {
      const title = String(heading.textContent || "").trim();
      if (!/^(faqs?|常见问题|supplier|about this supplier|关于供应商|关于此供应商)$/i.test(title)) return;
      let node = heading;
      while (node) {
        const next = node.nextSibling;
        node.remove();
        if (next && next.nodeType === 1 && /^H[1-6]$/.test(next.tagName)) break;
        node = next;
      }
    });
    return wrap.innerHTML;
  }

  function mediaItemUrl(item) {
    if (!item) return "";
    if (typeof item === "string") return item;
    const imageUrl = item.imageUrl;
    if (typeof imageUrl === "string") return imageUrl;
    return imageUrl?.big || imageUrl?.normal || item.url || item.original || "";
  }

  function parseAlibaba() {
    const detail = window.detailData || window.__DETAIL_DATA__ || null;
    const detailProduct = dig(detail, "globalData", "product") || {};
    const state =
      window.__INIT_DATA ||
      window.__STORE__ ||
      window.__PRELOADED_STATE__ ||
      detail ||
      null;
    const data = state?.data || state || {};
    const product =
      (detailProduct && (detailProduct.productId || detailProduct.subject) && detailProduct) ||
      dig(data, "product") ||
      dig(data, "productDetail") ||
      dig(data, "modules", "product") ||
      data;

    const title =
      dig(product, "subject") ||
      dig(product, "title") ||
      document.querySelector("h1")?.textContent?.trim() ||
      "";
    const productId =
      dig(product, "productId") ||
      dig(product, "id") ||
      (location.pathname.match(/_(\d+)\.html/) || [])[1] ||
      "";
    const price =
      unitPriceFromLadders(dig(product, "ladderPrice") || dig(product, "price", "productLadderPrices")) ||
      unitPrice(dig(product, "price", "maxPrice")) ||
      unitPrice(dig(product, "maxPrice")) ||
      unitPrice(dig(product, "price", "price")) ||
      unitPrice(dig(product, "price", "discountPrice")) ||
      unitPrice(dig(product, "minPrice"));
    const images = unique(
      [
        ...(dig(product, "mediaItems") || []).map(mediaItemUrl),
        ...(dig(detailProduct, "mediaItems") || []).map(mediaItemUrl),
        ...(dig(product, "images") || []),
      ].filter(Boolean)
    );

    const skus = [];
    let stockSum = 0;
    let hasStock = false;
    const skuList = dig(product, "sku", "skuList") || dig(product, "skuList") || [];
    (skuList || []).forEach((row, i) => {
      const stock = num(row.amountOnSale) ?? num(row.stock) ?? num(row.inventory);
      if (stock != null) {
        hasStock = true;
        stockSum += stock;
      }
      skus.push({
        sku: String(row.skuId || row.id || `sku_${i + 1}`),
        name: String(row.skuAttrs || row.name || `SKU ${i + 1}`).slice(0, 200),
        price: unitPrice(row.price) ?? price,
        stock,
      });
    });

    return {
      platform: "alibaba",
      productId: String(productId || ""),
      title,
      price,
      currency: dig(product, "price", "currency") || "USD",
      stock: hasStock ? stockSum : null,
      images,
      description: stripSkippedDescriptionModules(
        dig(product, "productHtmlDescription") ||
          structuredDescriptionToHtml(dig(detail, "nodeMap", "module_description", "privateData")) ||
          dig(product, "description") ||
          dig(product, "descriptionUrl") ||
          document.querySelector("#product-description, [class*='product-description'], [class*='detail-desc']")
            ?.innerHTML ||
          ""
      ),
      skus,
      moq:
        num(dig(product, "moq")) ||
        num(dig(product, "minOrderQuantity")) ||
        num(dig(product, "minOrder")) ||
        num(dig(product, "tradePrice", "minOrder")) ||
        num((document.body?.innerText || "").match(/Min\.?\s*Order[:\s]*([0-9][0-9,]*)/i)?.[1]),
      moqText:
        String(
          dig(product, "tradePrice", "minOrder") ||
            dig(product, "minOrder") ||
            (document.body?.innerText || "").match(/Min\.?\s*Order[:\s]*([^\n]+)/i)?.[1] ||
            ""
        ).trim(),
      store: readAlibabaStore(detail),
      source: "alibaba_init",
    };
  }

  function readAlibabaStore(detail) {
    const seller = dig(detail, "globalData", "seller") || {};
    const url =
      seller.companyUrl ||
      seller.homeUrl ||
      seller.esiteUrl ||
      document.querySelector('a[href*=".en.alibaba.com"], a[href*=".trustpass.alibaba.com"]')?.href ||
      "";
    let subdomain = "";
    try {
      const host = new URL(url, location.href).hostname.toLowerCase();
      const match =
        host.match(/^([a-z0-9-]+)\.(?:en|trustpass)\.alibaba\.com$/) ||
        host.match(/^([a-z0-9-]+)\.m\.en\.alibaba\.com$/);
      if (match && !["www", "sale", "login"].includes(match[1])) subdomain = match[1];
    } catch {
      subdomain = "";
    }
    const name =
      seller.companyName ||
      seller.supplierName ||
      seller.name ||
      document.querySelector('[class*="company-name"], [class*="companyName"], a[href*="company_profile"]')
        ?.textContent?.trim() ||
      "";
    const id = String(seller.companyId || seller.supplierId || seller.aliMemberId || "");
    if (!name && !id && !url && !subdomain) return null;
    return { name, id, url, subdomain };
  }

  function extract() {
    const host = location.hostname;
    try {
      let result = null;
      if (/aliexpress\./i.test(host)) {
        result = findAliExpressData();
      } else if (/1688\.com/i.test(host)) {
        result = parse1688();
      } else if (/alibaba\.com/i.test(host)) {
        result = parseAlibaba();
      }
      // 接口缓存兜底（各平台）
      if ((!result || result.stock == null) && window.__MALLSYNC_PDP_CACHE__?.data) {
        const ds = deepStock(window.__MALLSYNC_PDP_CACHE__.data);
        if (ds.found) {
          result = {
            ...(result || {}),
            platform:
              result?.platform ||
              (/1688/.test(host) ? "1688" : /alibaba/.test(host) ? "alibaba" : "aliexpress"),
            stock: ds.total != null ? ds.total : ds.sum,
            source: (result?.source || "") + "+net_cache",
          };
        }
      }
      return result;
    } catch (err) {
      return { error: String(err?.message || err) };
    }
  }

  function getMtopToken() {
    const m = document.cookie.match(/(?:^|;\s*)_m_h5_tk=([^;]+)/);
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

  async function mtopGet(api, version, dataObj) {
    const APP_KEY = "12574478";
    const acs = /aliexpress\.us/i.test(location.hostname)
      ? "https://acs.aliexpress.us"
      : "https://acs.aliexpress.com";
    const data = JSON.stringify(dataObj);
    const doRequest = async () => {
      const token = getMtopToken();
      const t = String(Date.now());
      const sign = md5(`${token}&${t}&${APP_KEY}&${data}`);
      const params = new URLSearchParams({
        jsv: "2.5.1",
        appKey: APP_KEY,
        t,
        sign,
        api,
        v: version,
        type: "originaljson",
        dataType: "json",
        data,
      });
      const res = await fetch(`${acs}/h5/${api}/${version}/?${params.toString()}`, {
        method: "GET",
        credentials: "include",
        headers: {
          Accept: "application/json",
          Referer: location.href,
        },
      });
      return res.json();
    };

    let json = await doRequest();
    // TOKEN 过期/缺失时重试一次
    const ret = String(json?.ret?.[0] || json?.ret || "");
    if (/TOKEN|FAIL_SYS/i.test(ret)) {
      await new Promise((r) => setTimeout(r, 200));
      json = await doRequest();
    }
    return json;
  }

  /** 页内直接打 AE PDP 接口拿库存价格（不新开窗口） */
  async function fetchAliExpressById(productId) {
    if (!productId) return null;
    const payload = {
      productId: String(productId),
      _lang: (document.documentElement.lang || "en_US").replace("-", "_"),
      _currency: detectCurrency(),
      country: detectCountry(),
      province: "",
      city: "",
      channel: "",
      pdp_ext_f: "{}",
      sourceType: "",
      clientType: "pc",
    };
    const json = await mtopGet("mtop.aliexpress.pdp.pc.query", "1.0", payload);
    const data = json?.data?.data || json?.data?.result || json?.data || null;
    if (!data) {
      return { error: String(json?.ret?.[0] || "pdp empty"), rawRet: json?.ret };
    }
    window.__MALLSYNC_PDP_CACHE__ = {
      url: "mtop.aliexpress.pdp.pc.query",
      capturedAt: Date.now(),
      data,
      rawType: "mtop",
    };
    const parsed = parseAliExpressFromRunParams(data);
    if (parsed) {
      parsed.productId = parsed.productId || String(productId);
      parsed.source = "mtop_pdp";
      if (parsed.stock == null) {
        const ds = deepStock(data);
        if (ds.found) parsed.stock = ds.total != null ? ds.total : ds.sum;
      }
    }
    return parsed;
  }

  async function fetchProductById(productId, platform) {
    const id = String(productId || "").trim();
    if (!id) return null;
    if (platform === "aliexpress" || /aliexpress\./i.test(location.hostname)) {
      return fetchAliExpressById(id);
    }
    // 其他平台先走当前页提取
    return extract();
  }

  function reply(requestId, payload) {
    window.postMessage(
      {
        source: "mallsync-page-inject",
        channel: CHANNEL,
        requestId,
        payload,
      },
      "*"
    );
  }

  window.addEventListener("message", async (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "mallsync-bridge") return;
    if (data.channel !== CHANNEL) return;

    try {
      if (data.action === "fetchProduct") {
        const payload = await fetchProductById(data.productId, data.platform);
        reply(data.requestId, payload);
        return;
      }
      reply(data.requestId, extract());
    } catch (err) {
      reply(data.requestId, { error: String(err?.message || err) });
    }
  });

  reply("boot", extract());
})();

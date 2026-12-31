(function (root) {
  const RESERVED_HOSTS = new Set([
    "www",
    "sale",
    "login",
    "passport",
    "message",
    "carp",
    "i",
    "activity",
    "offer",
    "rfq",
    "biz",
    "ug",
    "air",
    "onetalk",
    "m",
    "pages",
    "app",
    "open",
    "partner",
    "supplier",
    "sourcing",
  ]);

  function detectShop(urlString = typeof location !== "undefined" ? location.href : "") {
    let url;
    try {
      url = new URL(urlString);
    } catch {
      return null;
    }

    const host = url.hostname.toLowerCase();
    const match =
      host.match(/^([a-z0-9-]+)\.m\.(en|trustpass)\.alibaba\.com$/) ||
      host.match(/^([a-z0-9-]+)\.(en|trustpass)\.alibaba\.com$/) ||
      host.match(/^([a-z0-9-]+)\.alibaba\.com$/);
    if (!match) return null;

    const subdomain = match[1];
    if (RESERVED_HOSTS.has(subdomain)) return null;

    const desktopHost =
      match[2] === "trustpass"
        ? `${subdomain}.trustpass.alibaba.com`
        : `${subdomain}.en.alibaba.com`;

    return {
      subdomain,
      host,
      isMobile: /\.m\./.test(host),
      shopUrl: `https://${desktopHost}/`,
      listUrl: `https://${desktopHost}/productlist.html`,
      origin: url.origin,
    };
  }

  function isShopListPage(urlString = typeof location !== "undefined" ? location.href : "") {
    const shop = detectShop(urlString);
    if (!shop) return false;
    try {
      const path = new URL(urlString).pathname.toLowerCase();
      return (
        path === "/" ||
        /productlist/i.test(path) ||
        /productgrouplist/i.test(path) ||
        /featureproduct/i.test(path) ||
        /\/products?\.html$/i.test(path)
      );
    } catch {
      return false;
    }
  }

  function decodeModulePayload(raw) {
    const text = String(raw || "").trim();
    if (!text) return null;
    const attempts = [text];
    try {
      attempts.push(decodeURIComponent(text));
    } catch {
      // ignore
    }
    try {
      attempts.push(decodeURIComponent(decodeURIComponent(text)));
    } catch {
      // ignore
    }
    for (const item of attempts) {
      try {
        return JSON.parse(item);
      } catch {
        // continue
      }
    }
    return null;
  }

  function absUrl(href, base) {
    if (!href) return "";
    try {
      return new URL(href, base || "https://www.alibaba.com/").href;
    } catch {
      return String(href);
    }
  }

  function cleanText(value) {
    return String(value || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractProductId(urlOrId) {
    const text = String(urlOrId || "");
    if (/^\d{6,}$/.test(text)) return text;
    const m =
      text.match(/_(\d{6,})\.html/i) ||
      text.match(/\/product-detail\/[^/]*?(\d{6,})/i) ||
      text.match(/[?&]productId=(\d+)/i);
    return m ? m[1] : "";
  }

  function parsePriceRange(raw) {
    const text = cleanText(raw);
    const nums = [...text.replace(/,/g, "").matchAll(/(\d+(?:\.\d+)?)/g)].map((m) =>
      Number(m[1])
    );
    return {
      text,
      min: nums.length ? nums[0] : null,
      max: nums.length > 1 ? nums[nums.length - 1] : nums.length ? nums[0] : null,
    };
  }

  function parseMoq(raw) {
    if (raw == null || raw === "") return "";
    if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
    if (typeof raw === "object") {
      return parseMoq(raw.min ?? raw.value ?? raw.moq ?? raw.minOrder ?? "");
    }
    const text = cleanText(raw);
    const m = text.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
    return m ? m[1] : text;
  }

  function imageFromItem(item) {
    if (!item) return "";
    if (typeof item === "string") return item;
    return item.original || item.url || item.imageUrl || item.x350 || item.x220 || "";
  }

  function allImages(product) {
    const list = product?.imageUrlList || product?.images || product?.imageList || [];
    const urls = [];
    if (Array.isArray(list)) {
      for (const item of list) {
        const url = imageFromItem(item);
        if (url) urls.push(url);
      }
    }
    const fallback =
      product?.image ||
      product?.imageUrl ||
      product?.imgUrl ||
      product?.productImage ||
      "";
    if (fallback) urls.push(fallback);
    return [...new Set(urls.filter(Boolean))];
  }

  function firstImage(product) {
    return allImages(product)[0] || "";
  }

  function looksLikeProduct(node) {
    if (!node || typeof node !== "object" || Array.isArray(node)) return false;
    const id = extractProductId(node.id || node.productId || node.product_id || node.url || node.productUrl);
    const title = cleanText(node.subject || node.title || node.productTitle || node.name);
    if (!id || !title || title.length < 4) return false;
    return Boolean(
      node.subject ||
        node.fobPriceWithoutUnit ||
        node.fobPrice ||
        node.imageUrlList ||
        node.moq ||
        /product-detail|_(\d{6,})\.html/i.test(String(node.url || node.productUrl || ""))
    );
  }

  function normalizeProduct(raw, pageUrl, supplier) {
    const url = absUrl(raw.url || raw.productUrl || raw.link || raw.href || "", pageUrl);
    const productId = extractProductId(raw.id || raw.productId || raw.product_id || url);
    const title = cleanText(raw.subject || raw.title || raw.productTitle || raw.name);
    if (!productId && !title) return null;

    const priceRaw =
      raw.fobPriceWithoutUnit ||
      raw.fobPrice ||
      raw.priceText ||
      raw.price ||
      raw.localOriginalPriceRangeStr ||
      "";
    const price = parsePriceRange(
      typeof priceRaw === "object" ? priceRaw.min || priceRaw.value || JSON.stringify(priceRaw) : priceRaw
    );
    const images = allImages(raw)
      .map((item) => absUrl(item, pageUrl))
      .filter(Boolean);
    const sourceUrl =
      url ||
      (productId ? `https://www.alibaba.com/product-detail/_${productId}.html` : pageUrl);

    return {
      platform: "alibaba",
      productId,
      title: title.slice(0, 300),
      price: price.max ?? price.min,
      priceMax: price.max,
      priceText: price.text,
      currency: raw.currencyType || raw.currency || "USD",
      moq: parseMoq(raw.moq || raw.minOrder || raw.minOrderQuantity),
      unit: cleanText(raw.fobUnit || raw.unit || raw.quantityUnit || ""),
      images: images.slice(0, 30),
      sourceUrl,
      groupId: String(raw.groupId || raw.group_id || ""),
      groupName: cleanText(raw.groupName || raw.group || ""),
      sold180: raw.prodSold180 || raw.soldCount || "",
      orders: raw.prodOrdCnt || raw.orderCount || "",
      store: supplier
        ? {
            name: supplier.name || "",
            id: supplier.id || "",
            subdomain: supplier.subdomain || "",
            url: supplier.shopUrl || "",
          }
        : null,
      fromList: true,
      detailsSource: "alibaba_shop",
    };
  }

  function walkProducts(node, bag, seen) {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) walkProducts(item, bag, seen);
      return;
    }
    if (typeof node !== "object") return;
    if (looksLikeProduct(node)) {
      const id = extractProductId(node.id || node.productId || node.url || node.productUrl);
      if (id && !seen.has(id)) {
        seen.add(id);
        bag.push(node);
      }
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === "object") walkProducts(value, bag, seen);
    }
  }

  function readModuleBlobs(html) {
    const blobs = [];
    const re =
      /<([a-z0-9-]+)([^>]*?\smodule-data\s*=\s*(['"])([\s\S]*?)\3[^>]*)>/gi;
    let match;
    while ((match = re.exec(html))) {
      const attrs = match[2] || "";
      const nameMatch = attrs.match(/module-name\s*=\s*(['"])(.*?)\1/i);
      const payload = decodeModulePayload(match[4]);
      if (!payload) continue;
      blobs.push({
        moduleName: nameMatch ? nameMatch[2] : "",
        data: payload,
      });
    }
    return blobs;
  }

  function pickPagination(blobs, products) {
    for (const blob of blobs) {
      const data = blob?.data?.mds?.moduleData?.data || blob?.data?.moduleData?.data || blob?.data;
      const nav = data?.pageNavView;
      if (nav && typeof nav === "object") {
        const total = Number(nav.totalLines || nav.total || 0) || products.length;
        const pageSize = Number(nav.pageLines || nav.pageSize || 16) || 16;
        const page = Number(nav.currentPage || 1) || 1;
        return {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        };
      }
    }
    return {
      page: 1,
      pageSize: products.length || 16,
      total: products.length,
      totalPages: 1,
    };
  }

  function pickSupplier(html, blobs, shop, pageUrl) {
    let name = "";
    let id = "";
    for (const blob of blobs) {
      const gdc = blob?.data?.gdc;
      if (gdc?.companyId && !id) id = String(gdc.companyId);
      const data = blob?.data?.mds?.moduleData?.data || blob?.data?.moduleData?.data || {};
      if (!name) {
        name = cleanText(data.companyName || data.supplierName || data.shopName || "");
      }
    }

    const titleMatch = String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = cleanText(titleMatch ? titleMatch[1] : "");
    if (!name && title.includes(" - ")) {
      name = title.split(" - ").slice(1).join(" - ").trim();
    }
    if (!name) name = shop?.subdomain || "";

    return {
      name,
      id,
      subdomain: shop?.subdomain || "",
      shopUrl: shop?.shopUrl || "",
      pageUrl,
      title,
    };
  }

  function isCaptchaHtml(html) {
    const text = String(html || "");
    return (
      /punish-component|sufei-punish|Captcha Interception|验证码拦截|_____tmd_____/i.test(text) &&
      !/module-data|product-detail/i.test(text)
    );
  }

  function scrapeLinksFromHtml(html, pageUrl, supplier) {
    const products = [];
    const seen = new Set();
    const re =
      /<a\b[^>]*href\s*=\s*(['"])([^'"]*(?:product-detail|_(\d{6,})\.html)[^'"]*)\1[^>]*>([\s\S]*?)<\/a>/gi;
    let match;
    while ((match = re.exec(html))) {
      const href = absUrl(match[2], pageUrl);
      const productId = extractProductId(href);
      const title = cleanText(match[4]);
      if (!productId || seen.has(productId)) continue;
      if (!title || title.length < 6) continue;
      seen.add(productId);
      products.push(
        normalizeProduct(
          { id: productId, title, url: href },
          pageUrl,
          supplier
        )
      );
    }
    return products.filter(Boolean);
  }

  function parseShopHtml(html, pageUrl) {
    const shop = detectShop(pageUrl);
    if (isCaptchaHtml(html)) {
      return {
        ok: false,
        captcha: true,
        error: "页面触发了验证码拦截",
        shop,
        supplier: pickSupplier(html, [], shop, pageUrl),
        products: [],
        pagination: { page: 1, pageSize: 16, total: 0, totalPages: 0 },
      };
    }

    const blobs = readModuleBlobs(html);
    const rawProducts = [];
    const seen = new Set();
    for (const blob of blobs) walkProducts(blob.data, rawProducts, seen);

    const supplier = pickSupplier(html, blobs, shop, pageUrl);
    let products = rawProducts
      .map((item) => normalizeProduct(item, pageUrl, supplier))
      .filter(Boolean);

    if (!products.length) {
      products = scrapeLinksFromHtml(html, pageUrl, supplier);
    }

    return {
      ok: products.length > 0,
      captcha: false,
      shop,
      supplier,
      products,
      pagination: pickPagination(blobs, products),
      error: products.length ? "" : "未解析到商品",
    };
  }

  function scrapeDomProducts(doc, pageUrl, supplier) {
    const products = [];
    const seen = new Set();
    const anchors = [...(doc.querySelectorAll?.("a[href]") || [])];
    for (const a of anchors) {
      const href = absUrl(a.getAttribute("href") || a.href || "", pageUrl);
      if (!/product-detail|_(\d{6,})\.html/i.test(href)) continue;
      const productId = extractProductId(href);
      if (!productId || seen.has(productId)) continue;

      const card =
        a.closest("li, article, [class*='card'], [class*='item'], [class*='offer'], [class*='product']") ||
        a.parentElement;
      const title =
        cleanText(
          card?.querySelector?.("h2, h3, [class*='title'], [class*='Title']")?.textContent
        ) ||
        cleanText(a.getAttribute("title") || a.getAttribute("aria-label") || a.textContent);
      if (!title || title.length < 6) continue;

      const priceText = cleanText(
        card?.querySelector?.("[class*='price'], [class*='Price']")?.textContent || ""
      );
      const moqText = cleanText(card?.innerText || "").match(/Min\.?\s*Order[:\s]*([^\n]+)/i);
      const img = card?.querySelector?.("img");
      const image =
        img?.getAttribute("src") ||
        img?.getAttribute("data-src") ||
        img?.getAttribute("data-lazy-src") ||
        "";

      seen.add(productId);
      products.push(
        normalizeProduct(
          {
            id: productId,
            title,
            url: href,
            priceText,
            moq: moqText ? moqText[1] : "",
            image,
          },
          pageUrl,
          supplier
        )
      );
    }
    return products.filter(Boolean);
  }

  function parseShopDocument(doc = document, pageUrl = location.href) {
    const html = doc.documentElement ? doc.documentElement.outerHTML : "";
    const parsed = parseShopHtml(html, pageUrl);
    const supplier = parsed.supplier;
    const seen = new Set(parsed.products.map((p) => p.productId).filter(Boolean));
    for (const item of scrapeDomProducts(doc, pageUrl, supplier)) {
      if (item.productId && seen.has(item.productId)) continue;
      if (item.productId) seen.add(item.productId);
      parsed.products.push(item);
    }
    parsed.ok = parsed.products.length > 0;
    if (parsed.ok) parsed.error = "";
    return parsed;
  }

  function currentListPage(urlString) {
    try {
      const path = new URL(urlString).pathname;
      const m = path.match(/productlist-(\d+)\.html/i);
      return m ? Number(m[1]) : 1;
    } catch {
      return 1;
    }
  }

  function buildListPageUrl(page, currentUrl) {
    const url = new URL(currentUrl);
    const nextPage = Math.max(1, Number(page) || 1);
    if (/productlist(-\d+)?\.html/i.test(url.pathname)) {
      url.pathname =
        nextPage <= 1
          ? url.pathname.replace(/productlist-\d+\.html/i, "productlist.html")
          : url.pathname.replace(/productlist(-\d+)?\.html/i, `productlist-${nextPage}.html`);
    } else if (/productgrouplist-\d+(-\d+)?/i.test(url.pathname)) {
      url.pathname = url.pathname.replace(
        /productgrouplist-(\d+)(?:-\d+)?/i,
        nextPage <= 1 ? "productgrouplist-$1" : `productgrouplist-$1-${nextPage}`
      );
    } else {
      url.pathname = nextPage <= 1 ? "/productlist.html" : `/productlist-${nextPage}.html`;
    }
    url.searchParams.delete("spm");
    return url.href;
  }

  function csvEscape(value) {
    const raw = String(value ?? "");
    const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
    return safe;
  }

  function productsToCsv(products, supplier) {
    const header = [
      "supplier_name",
      "supplier_id",
      "supplier_shop",
      "supplier_url",
      "product_id",
      "title",
      "price_text",
      "price_min",
      "price_max",
      "currency",
      "moq",
      "unit",
      "product_url",
      "image_url",
      "group_id",
    ];
    const rows = [header.join(",")];
    for (const item of products) {
      rows.push(
        [
          supplier?.name || item.store?.name || "",
          supplier?.id || item.store?.id || "",
          supplier?.subdomain || item.store?.subdomain || "",
          supplier?.shopUrl || item.store?.url || "",
          item.productId || "",
          item.title || "",
          item.priceText || "",
          item.price ?? "",
          item.priceMax ?? "",
          item.currency || "USD",
          item.moq || "",
          item.unit || "",
          item.sourceUrl || "",
          item.images?.[0] || "",
          item.groupId || "",
        ]
          .map(csvEscape)
          .join(",")
      );
    }
    return `\uFEFF${rows.join("\n")}`;
  }

  function downloadText(filename, text, mime) {
    const blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    a.style.display = "none";
    document.documentElement.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1500);
  }

  function stamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  }

  root.MallSyncAlibabaShop = {
    detectShop,
    isShopListPage,
    parseShopHtml,
    parseShopDocument,
    isCaptchaHtml,
    currentListPage,
    buildListPageUrl,
    productsToCsv,
    downloadText,
    stamp,
    extractProductId,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);

(function (root) {
  const { extractProductId } = root.MallSyncPlatforms;

  function text(el) {
    return el ? String(el.textContent || "").replace(/\s+/g, " ").trim() : "";
  }

  function html(el) {
    return el ? String(el.innerHTML || "").trim() : "";
  }

  function stripSkippedDescriptionModules(markup) {
    const raw = String(markup || "");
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

  function pickDescription(selectors) {
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      const markup = stripSkippedDescriptionModules(html(el));
      if (markup && markup.length > 20) return markup;
      const plain = text(el);
      if (plain && plain.length > 20) return plain;
    }
    const iframe = document.querySelector(
      'iframe[src*="desc"], iframe[id*="desc"], iframe[class*="desc"]'
    );
    const iframeSrc = attr(iframe, "src");
    if (iframeSrc) return toAbsoluteUrl(iframeSrc);
    return "";
  }

  function attr(el, name) {
    return el ? el.getAttribute(name) || "" : "";
  }

  function unique(list) {
    return [...new Set((list || []).filter(Boolean))];
  }

  function toAbsoluteUrl(src) {
    if (!src) return "";
    try {
      return new URL(src, location.href).href;
    } catch {
      return src;
    }
  }

  function parsePrice(raw) {
    return root.MallSyncPageBridge?.parsePrice
      ? root.MallSyncPageBridge.parsePrice(raw)
      : fallbackParsePrice(raw);
  }

  function parseUnitPrice(raw) {
    if (root.MallSyncPageBridge?.parseUnitPrice) {
      return root.MallSyncPageBridge.parseUnitPrice(raw);
    }
    if (raw == null || raw === "") return null;
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    const nums = [...String(raw).replace(/,/g, "").matchAll(/(\d+(?:\.\d+)?)/g)]
      .map((match) => Number(match[1]))
      .filter((num) => Number.isFinite(num));
    if (!nums.length) return fallbackParsePrice(raw);
    return Math.max(...nums);
  }

  function fallbackParsePrice(raw) {
    if (raw == null || raw === "") return null;
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    const cleaned = String(raw)
      .replace(/[^\d.,\-]/g, "")
      .replace(/,(?=\d{3}(?:\D|$))/g, "")
      .replace(",", ".");
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function readJsonLd() {
    const scripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent || "null");
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          if (!item) continue;
          if (item["@type"] === "Product" || item["@type"]?.includes?.("Product")) {
            return item;
          }
          if (Array.isArray(item["@graph"])) {
            const product = item["@graph"].find((n) =>
              String(n["@type"] || "").includes("Product")
            );
            if (product) return product;
          }
        }
      } catch {
        // ignore
      }
    }
    return null;
  }

  function readMeta(name) {
    const el =
      document.querySelector(`meta[property="${name}"]`) ||
      document.querySelector(`meta[name="${name}"]`);
    return attr(el, "content");
  }

  function collectImagesFromDom(selectors) {
    const urls = [];
    for (const selector of selectors) {
      document.querySelectorAll(selector).forEach((img) => {
        const src =
          attr(img, "data-src") ||
          attr(img, "data-lazy-src") ||
          attr(img, "src") ||
          attr(img, "data-image");
        if (src && !/data:image|sprite|icon|logo|avatar/i.test(src)) {
          urls.push(toAbsoluteUrl(src.replace(/_\d+x\d+\./, ".")));
        }
      });
    }
    return unique(urls);
  }

  function extractSkuRowsFromDom() {
    const rows = [];
    document
      .querySelectorAll('[class*="sku"], [class*="Sku"], [data-sku], [class*="sku-item"]')
      .forEach((rootEl, index) => {
        const value = text(rootEl);
        const price = parsePrice(text(rootEl.querySelector('[class*="price"]')));
        if (value && value.length < 120) {
          rows.push({
            sku: `sku_${index + 1}`,
            name: value.slice(0, 120),
            price,
            stock: null,
          });
        }
      });
    const seen = new Set();
    return rows
      .filter((row) => {
        const key = row.name.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 80);
  }

  function pickCollectedPrice(base, rich) {
    const richPrice = rich?.price != null && rich.price !== "" ? Number(rich.price) : null;
    const basePrice = base?.price != null && base.price !== "" ? Number(base.price) : null;
    const platform = String(rich?.platform || base?.platform || "").toLowerCase();
    if (platform === "alibaba" || platform === "1688") {
      if (Number.isFinite(richPrice) && Number.isFinite(basePrice)) {
        return Math.max(richPrice, basePrice);
      }
    }
    if (Number.isFinite(richPrice)) return richPrice;
    if (Number.isFinite(basePrice)) return basePrice;
    return rich?.price != null ? rich.price : base?.price;
  }

  function mergeProduct(base, rich) {
    if (!rich) return base;
    const skus =
      Array.isArray(rich.skus) && rich.skus.length
        ? rich.skus
        : base.skus || [];

    let stock = rich.stock != null ? rich.stock : base.stock;
    if (stock == null && skus.some((s) => s.stock != null)) {
      stock = skus.reduce((sum, s) => sum + (Number(s.stock) || 0), 0);
    }

    const pickTitle = (a, b) => {
      const clean = (t) => String(t || "").replace(/\s+/g, " ").trim();
      const A = clean(a);
      const B = clean(b);
      const bad = (t) =>
        !t || /^(aliexpress|alibaba|1688|welcome\s*gifts)$/i.test(t);
      if (bad(A) && !bad(B)) return B;
      if (bad(B) && !bad(A)) return A;
      return A.length >= B.length ? A || B : B || A;
    };

    return {
      ...base,
      ...rich,
      title: pickTitle(rich.title, base.title),
      productId: rich.productId || base.productId,
      price: pickCollectedPrice(base, rich),
      currency:
        (rich.platform || base.platform) === "alibaba"
          ? "USD"
          : rich.currency || base.currency,
      stock,
      images: unique([...(rich.images || []), ...(base.images || [])]).slice(0, 30),
      description: rich.description || base.description || "",
      skus,
      store: rich.store || base.store || null,
      orders: rich.orders || base.orders || "",
      rating: rich.rating != null ? rich.rating : base.rating,
      specs: rich.specs?.length ? rich.specs : base.specs || [],
      shipping: rich.shipping || base.shipping || null,
      moq: rich.moq != null ? rich.moq : base.moq,
      moqText: rich.moqText || base.moqText || "",
      detailsSource: rich.source || base.detailsSource || "dom",
    };
  }

  function parseMoqFromText(raw) {
    const textValue = String(raw || "").replace(/\s+/g, " ");
    const match =
      textValue.match(/Min\.?\s*Order[:\s]*([0-9][0-9,]*(?:\.\d+)?\s*[A-Za-z\u4e00-\u9fff]*)/i) ||
      textValue.match(/MOQ[:\s]*([0-9][0-9,]*(?:\.\d+)?\s*[A-Za-z\u4e00-\u9fff]*)/i) ||
      textValue.match(/起订量?[:\s]*([0-9][0-9,]*)/);
    if (!match) return { moq: null, moqText: "" };
    const moqText = match[1].replace(/\s+/g, " ").trim();
    const num = Number(moqText.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/)?.[1]);
    return { moq: Number.isFinite(num) ? num : null, moqText };
  }

  function readMoqFromDom() {
    return parseMoqFromText(document.body?.innerText || "");
  }

  function extractAliExpressDom() {
    const jsonLd = readJsonLd();
    return {
      platform: "aliexpress",
      productId: extractProductId("aliexpress"),
      title:
        text(document.querySelector("h1")) ||
        jsonLd?.name ||
        readMeta("og:title") ||
        document.title,
      price:
        parsePrice(jsonLd?.offers?.price) ||
        parsePrice(jsonLd?.offers?.[0]?.price) ||
        parsePrice(text(document.querySelector('[class*="price--current"]'))) ||
        parsePrice(readMeta("og:price:amount")),
      currency:
        jsonLd?.offers?.priceCurrency ||
        jsonLd?.offers?.[0]?.priceCurrency ||
        readMeta("og:price:currency") ||
        "USD",
      stock: null,
      images: unique([
        ...(Array.isArray(jsonLd?.image) ? jsonLd.image : jsonLd?.image ? [jsonLd.image] : []),
        readMeta("og:image"),
        ...collectImagesFromDom([
          '[class*="gallery"] img',
          '[class*="image-view"] img',
          '[class*="main-image"] img',
        ]),
      ]).slice(0, 20),
      description:
        pickDescription([
          '[id*="product-description"]',
          '[class*="description"]',
          "#product-description",
          '[class*="detail-desc"]',
        ]) ||
        jsonLd?.description ||
        readMeta("og:description"),
      skus: extractSkuRowsFromDom(),
      sourceUrl: location.href,
      store: readStoreFromDom("aliexpress"),
      ...readMoqFromDom(),
      detailsSource: "dom",
    };
  }

  function extractAlibabaDom() {
    const jsonLd = readJsonLd();
    return {
      platform: "alibaba",
      productId: extractProductId("alibaba"),
      title:
        text(document.querySelector("h1")) ||
        jsonLd?.name ||
        readMeta("og:title") ||
        document.title,
      price: parseUnitPrice(
        jsonLd?.offers?.highPrice ||
          jsonLd?.offers?.price ||
          jsonLd?.offers?.lowPrice ||
          text(document.querySelector('[class*="price"]'))
      ),
      currency: "USD",
      stock: null,
      images: unique([
        ...(Array.isArray(jsonLd?.image) ? jsonLd.image : jsonLd?.image ? [jsonLd.image] : []),
        readMeta("og:image"),
        ...collectImagesFromDom([
          '[class*="gallery"] img',
          '[class*="main-image"] img',
          '[class*="image-view"] img',
        ]),
      ]).slice(0, 20),
      description:
        pickDescription([
          "#product-description",
          '[class*="product-description"]',
          '[class*="detail-desc"]',
          '[class*="description-layout"]',
          '[module-title*="description"]',
          '[class*="description"]',
        ]) ||
        jsonLd?.description ||
        readMeta("og:description"),
      skus: extractSkuRowsFromDom(),
      sourceUrl: location.href,
      store: readStoreFromDom("alibaba"),
      ...readMoqFromDom(),
      detailsSource: "dom",
    };
  }

  function extract1688Dom() {
    return {
      platform: "1688",
      productId: extractProductId("1688"),
      title:
        text(document.querySelector("h1")) ||
        text(document.querySelector('[class*="title"]')) ||
        readMeta("og:title") ||
        document.title,
      price:
        parseUnitPrice(text(document.querySelector('[class*="price"]'))) ||
        parsePrice(readMeta("og:price:amount")),
      currency: "CNY",
      stock: null,
      images: unique([
        readMeta("og:image"),
        ...collectImagesFromDom([
          '[class*="gallery"] img',
          '[class*="main-image"] img',
          '[class*="image-view"] img',
        ]),
      ]).slice(0, 20),
      description:
        pickDescription(['[id*="detail"]', '[class*="detail-desc"]', '[class*="detail"]']) ||
        readMeta("og:description"),
      skus: extractSkuRowsFromDom(),
      sourceUrl: location.href,
      store: readStoreFromDom("1688"),
      ...readMoqFromDom(),
      detailsSource: "dom",
    };
  }

  function readStoreFromDom(platform) {
    const shopApi = root.MallSyncAlibabaShop;
    const shop = shopApi?.detectShop?.();
    if (shop) {
      const parsed = shopApi.parseShopDocument?.(document, location.href);
      return {
        name: parsed?.supplier?.name || shop.subdomain || "",
        id: parsed?.supplier?.id || "",
        subdomain: shop.subdomain || "",
        url: shop.shopUrl || "",
      };
    }

    const anchors = [...document.querySelectorAll("a[href]")];
    const shopLink = anchors.find((a) => {
      const href = a.href || "";
      if (platform === "1688") return /([a-z0-9-]+)\.1688\.com/i.test(href) && !/detail\.1688\.com/i.test(href);
      if (platform === "aliexpress") return /aliexpress\.[^/]+\/store\//i.test(href);
      return /([a-z0-9-]+)\.(?:en|trustpass)\.alibaba\.com/i.test(href) && !/www\.alibaba\.com/i.test(href);
    });
    const name =
      text(document.querySelector('[class*="company-name"], [class*="companyName"], [class*="shop-name"], [class*="store-name"]')) ||
      text(shopLink) ||
      "";
    let subdomain = "";
    let url = shopLink?.href || "";
    try {
      const host = new URL(url || location.href).hostname.toLowerCase();
      const match =
        host.match(/^([a-z0-9-]+)\.(?:en|trustpass|m\.en)\.alibaba\.com$/) ||
        host.match(/^([a-z0-9-]+)\.1688\.com$/);
      if (match && !["www", "detail", "sale"].includes(match[1])) subdomain = match[1];
    } catch {
      subdomain = "";
    }
    if (!name && !url && !subdomain) return null;
    return { name, id: "", url, subdomain };
  }

  async function extractCurrentProductAsync(options = {}) {
    const platform = root.MallSyncPlatforms.detectPlatform();
    if (!platform) {
      return { ok: false, error: "当前站点不受支持" };
    }

    let base;
    if (platform.id === "aliexpress") base = extractAliExpressDom();
    else if (platform.id === "alibaba") base = extractAlibabaDom();
    else if (platform.id === "1688") base = extract1688Dom();
    else return { ok: false, error: "未知平台" };

    // 1) 先读页面已有数据 / 网络缓存
    let rich = null;
    try {
      rich = await root.MallSyncPageBridge.requestPageData(2000);
    } catch {
      rich = null;
    }
    let product = mergeProduct(base, rich);

    // 2) 页内直接调 PDP 接口（DSers 同类，不新开窗口）
    const pid = product.productId || extractProductId(platform.id);
    if (pid && (product.stock == null || !product.skus?.length || options.forceEnrich)) {
      try {
        const apiData = await root.MallSyncPageBridge.requestProductById(
          pid,
          platform.id
        );
        if (apiData && !apiData.error) {
          product = mergeProduct(product, apiData);
        }
      } catch {
        // ignore
      }
    }

    // 详情描述若是链接，先拉成 HTML，方便入库后下载描述图
    if (/^https?:\/\//i.test(String(product.description || "").trim())) {
      try {
        const descRes = await fetch(product.description, { credentials: "include" });
        const descText = await descRes.text();
        if (descRes.ok && descText) {
          try {
            const json = JSON.parse(descText);
            product.description = stripSkippedDescriptionModules(
              json?.data?.productHtmlDescription || json?.productHtmlDescription || descText
            );
          } catch {
            product.description = stripSkippedDescriptionModules(descText);
          }
        }
      } catch {
        // keep url for server-side fetch
      }
    }

    // 3) HTML 兜底
    if (
      (product.stock == null || !product.description || (product.images || []).length < 2) &&
      product.sourceUrl
    ) {
      try {
        const remote = await root.MallSyncPageBridge.enrichFromProductUrl(
          product.sourceUrl,
          platform.id
        );
        product = mergeProduct(product, remote);
      } catch {
        // ignore
      }
    }

    if (!product.title) {
      return { ok: false, error: "未能识别商品标题" };
    }

    return {
      ok: true,
      platform: platform.id,
      isProductPage: platform.isProductPage,
      product: {
        ...product,
        platform: platform.id,
        sourceUrl: product.sourceUrl || location.href,
        productId: product.productId || extractProductId(platform.id, product.sourceUrl),
        collectedAt: new Date().toISOString(),
        pageTitle: document.title,
      },
    };
  }

  // 兼容同步调用：返回缓存/DOM 快照；真正采集走 async
  function extractCurrentProduct() {
    const platform = root.MallSyncPlatforms.detectPlatform();
    if (!platform) return { ok: false, error: "当前站点不受支持" };
    let product;
    if (platform.id === "aliexpress") product = extractAliExpressDom();
    else if (platform.id === "alibaba") product = extractAlibabaDom();
    else if (platform.id === "1688") product = extract1688Dom();
    else return { ok: false, error: "未知平台" };
    if (!product.title) return { ok: false, error: "未能识别商品标题" };
    return {
      ok: true,
      platform: platform.id,
      isProductPage: platform.isProductPage,
      product: {
        ...product,
        collectedAt: new Date().toISOString(),
        pageTitle: document.title,
      },
    };
  }

  root.MallSyncExtractors = {
    extractCurrentProduct,
    extractCurrentProductAsync,
    parsePrice,
    parseUnitPrice,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);

(function (root) {
  const MARK = "data-mallsync-injected";
  const SKIP = "data-mallsync-skip";

  /** Choice / Bundle 不采集、不显示按钮 */
  function shouldSkipCard(card) {
    if (!card) return false;
    if (card.getAttribute(SKIP) === "1") return true;

    const visibleText = (card.innerText || "").replace(/\s+/g, " ");
    if (
      /(^|\s)Choice(\s|$)/.test(visibleText) ||
      /AliExpress\s*Choice/i.test(visibleText) ||
      /(^|\s)Bundle(\s|$)/i.test(visibleText) ||
      /AliExpress\s*Bundle/i.test(visibleText) ||
      /组合装|捆绑装|套装专区/i.test(visibleText)
    ) {
      // Bundle / Choice 常见为独立徽章，避免标题里偶然单词误伤时再确认 DOM
      if (
        /(^|\s)Choice(\s|$)/i.test(visibleText) ||
        /(^|\s)Bundle(\s|$)/i.test(visibleText) ||
        /AliExpress\s*(Choice|Bundle)/i.test(visibleText)
      ) {
        return true;
      }
    }

    const badge = card.querySelector(
      [
        '[class*="choice-tag"]',
        '[class*="ChoiceTag"]',
        '[class*="choiceBadge"]',
        '[class*="product-card-choice"]',
        '[class*="manhattan--choice"]',
        '[class*="ChoiceLogo"]',
        'img[alt*="Choice" i]',
        '[aria-label*="Choice" i]',
        '[data-spm*="choice"]',
        '[class*="bundle-tag"]',
        '[class*="BundleTag"]',
        '[class*="bundleBadge"]',
        '[class*="product-card-bundle"]',
        '[class*="BundleLogo"]',
        'img[alt*="Bundle" i]',
        '[aria-label*="Bundle" i]',
        '[data-spm*="bundle"]',
      ].join(",")
    );
    if (badge) return true;

    const attrs = [
      card.getAttribute("class") || "",
      card.getAttribute("data-product-type") || "",
      card.getAttribute("data-pl") || "",
      card.getAttribute("data-qa-choice") || "",
      card.getAttribute("data-qa-bundle") || "",
    ]
      .join(" ")
      .toLowerCase();

    return (
      attrs.includes("choice-item") ||
      attrs.includes("is-choice") ||
      attrs.includes("product-card-choice") ||
      attrs.includes("ae-choice") ||
      attrs.includes("bundle-item") ||
      attrs.includes("is-bundle") ||
      attrs.includes("product-card-bundle") ||
      attrs.includes("ae-bundle")
    );
  }

  function isChoiceCard(card) {
    return shouldSkipCard(card);
  }

  function isBundlePage() {
    const text = (document.body?.innerText || "").slice(0, 4000);
    if (/(^|\s)Bundle(\s|$)/m.test(text) || /AliExpress\s*Bundle/i.test(text)) {
      const badge = document.querySelector(
        [
          '[class*="bundle-tag"]',
          '[class*="BundleTag"]',
          '[class*="bundleBadge"]',
          '[class*="BundleLogo"]',
          'img[alt*="Bundle" i]',
          '[aria-label*="Bundle" i]',
          '[data-spm*="bundle"]',
          'h1 ~ *[class*="bundle" i]',
        ].join(",")
      );
      if (badge) return true;
      // 标题附近短文本含 Bundle 徽章
      const title = document.querySelector('h1[data-pl="product-title"], h1');
      const near = title?.parentElement?.innerText || title?.innerText || "";
      if (/(^|\s)Bundle(\s|$)/.test(near.replace(/\s+/g, " "))) return true;
    }
    return false;
  }

  function findProductLink(card) {
    const anchors = [...card.querySelectorAll("a[href]")];
    // 优先真实商品链接，跳过 WelcomeGifts / SSR 活动壳页
    const ranked = anchors.filter((a) => {
      const href = a.href || "";
      if (!href || href === "#" || href.startsWith("javascript:")) return false;
      if (/welcomegift|\/ssr\/\d+/i.test(href) && !/\/item\/\d+/i.test(href)) {
        return false;
      }
      return true;
    });
    for (const a of ranked) {
      const href = a.href || "";
      if (/\/item\/\d+/i.test(href) || /\/i\/\d+/i.test(href)) return a;
      if (/\/offer\/\d+/i.test(href)) return a;
      if (/product-detail/i.test(href) || /_(\d{6,})\.html/i.test(href)) return a;
    }
    // 仍没有时再允许带 productIds 的活动链接
    for (const a of anchors) {
      const href = a.href || "";
      if (/productIds?=\d{6,}/i.test(href) || /x_object_id[=:%]\d{6,}/i.test(href)) {
        return a;
      }
    }
    return ranked[0] || anchors[0] || null;
  }

  function extractProductIdFromHref(href) {
    const { extractProductId, detectPlatform } = root.MallSyncPlatforms;
    const platform = detectPlatform(href) || detectPlatform();
    if (!platform) return "";
    return extractProductId(platform.id, href);
  }

  function extractProductIdFromCard(card, href) {
    let id = extractProductIdFromHref(href);
    if (id) return id;
    const html = card?.outerHTML || "";
    const m =
      html.match(/\/item\/(\d{6,})/i) ||
      html.match(/productIds?[=:\\"]+(\d{6,})/i) ||
      html.match(/x_object_id[=:%:\\"]+(\d{6,})/i) ||
      html.match(/data-product-id=["']?(\d{6,})/i);
    return m ? m[1] : "";
  }

  function normalizeAliExpressUrl(href, productId) {
    if (!productId) return href;
    if (/welcomegift|\/ssr\/\d+/i.test(href) || !/\/item\/\d+/i.test(href)) {
      const host = /aliexpress\.us/i.test(href)
        ? "https://www.aliexpress.us"
        : "https://www.aliexpress.com";
      return `${host}/item/${productId}.html`;
    }
    return href;
  }

  function pickCardImage(card) {
    const imgs = [...(card?.querySelectorAll?.("img") || [])];
    for (const img of imgs) {
      const raw =
        img.currentSrc ||
        img.src ||
        img.getAttribute("data-src") ||
        img.getAttribute("data-lazy-src") ||
        img.getAttribute("src") ||
        "";
      const url = root.MallSyncBatch?.normalizeImageUrl
        ? root.MallSyncBatch.normalizeImageUrl(raw)
        : raw;
      if (!url) continue;
      if (/data:image|sprite|icon|logo|avatar|tps-\d+-\d+/i.test(url)) continue;
      if (/\.svg(?:$|\?)/i.test(url)) continue;
      return url;
    }
    return "";
  }

  function parseCardMoq(card) {
    const textValue = String(card?.innerText || "").replace(/\s+/g, " ");
    const match =
      textValue.match(/Min\.?\s*Order[:\s]*([0-9][0-9,]*(?:\.\d+)?\s*[A-Za-z\u4e00-\u9fff]*)/i) ||
      textValue.match(/MOQ[:\s]*([0-9][0-9,]*(?:\.\d+)?\s*[A-Za-z\u4e00-\u9fff]*)/i) ||
      textValue.match(/起订量?[:\s]*([0-9][0-9,]*)/);
    if (!match) return { moq: null, moqText: "" };
    const moqText = match[1].replace(/\s+/g, " ").trim();
    const num = Number(moqText.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/)?.[1]);
    return { moq: Number.isFinite(num) ? num : null, moqText };
  }

  function extractFromCard(card) {
    const link = findProductLink(card);
    const rawHref = link?.href || location.href;
    const platform = root.MallSyncPlatforms.detectPlatform(rawHref) ||
      root.MallSyncPlatforms.detectPlatform(location.href);
    const titleCandidates = [
      card.querySelector(
        "h1, h2, h3, [class*='title'], [class*='Title'], [class*='multi--title']"
      )?.textContent,
      link?.getAttribute("title"),
      link?.getAttribute("aria-label"),
      [...card.querySelectorAll("a[href]")]
        .map((a) => a.getAttribute("title") || a.getAttribute("aria-label") || "")
        .find((t) => t && !/welcome\s*gifts/i.test(t)),
      link?.textContent,
    ];
    let title = "";
    for (const raw of titleCandidates) {
      const t = String(raw || "").replace(/\s+/g, " ").trim();
      if (!t || /^welcome\s*gifts$/i.test(t)) continue;
      title = t;
      break;
    }

    const image = pickCardImage(card);

    const priceText =
      (
        card.querySelector(
          '[class*="price"], [class*="Price"], [class*="cost"]'
        )?.textContent || ""
      ).replace(/\s+/g, " ").trim();

    const price =
      platform?.id === "alibaba" || platform?.id === "1688"
        ? root.MallSyncExtractors.parseUnitPrice(priceText)
        : root.MallSyncExtractors.parsePrice(priceText);
    const moqInfo = parseCardMoq(card);
    const productId = extractProductIdFromCard(card, rawHref);
    const href =
      platform?.id === "aliexpress"
        ? normalizeAliExpressUrl(rawHref, productId)
        : rawHref;

    return {
      platform: platform?.id || "unknown",
      productId,
      title: title.slice(0, 300),
      price,
      currency:
        platform?.id === "1688"
          ? "CNY"
          : platform?.id === "alibaba"
            ? "USD"
            : /¥|￥|CNY/i.test(priceText)
              ? "CNY"
              : "USD",
      images: image ? [image] : [],
      description: "",
      skus: [],
      stock: null,
      moq: moqInfo.moq,
      moqText: moqInfo.moqText,
      sourceUrl: href,
      collectedAt: new Date().toISOString(),
      fromList: true,
      store: readShopStore(),
    };
  }

  let cachedShopStore = undefined;
  let cachedShopHref = "";
  function readShopStore() {
    const shopApi = root.MallSyncAlibabaShop;
    if (!shopApi?.detectShop?.()) return null;
    if (cachedShopStore !== undefined && cachedShopHref === location.href) {
      return cachedShopStore;
    }
    const parsed = shopApi.parseShopDocument?.(document, location.href);
    const shop = shopApi.detectShop();
    cachedShopHref = location.href;
    cachedShopStore =
      parsed?.supplier || shop
        ? {
            name: parsed?.supplier?.name || shop?.subdomain || "",
            id: parsed?.supplier?.id || "",
            subdomain: shop?.subdomain || "",
            url: shop?.shopUrl || "",
          }
        : null;
    return cachedShopStore;
  }

  function mergeRich(base, rich) {
    if (!rich) return base;
    const skus = rich.skus?.length ? rich.skus : base.skus || [];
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
      price: rich.price != null ? rich.price : base.price,
      currency:
        (rich.platform || base.platform) === "alibaba"
          ? "USD"
          : rich.currency || base.currency,
      stock,
      images: [...new Set([...(rich.images || []), ...(base.images || [])])].filter(Boolean).slice(0, 30),
      description: rich.description || base.description || "",
      skus,
      moq: rich.moq != null ? rich.moq : base.moq,
      moqText: rich.moqText || base.moqText || "",
      sourceUrl: base.sourceUrl,
      platform: base.platform,
      fromList: true,
      collectedAt: new Date().toISOString(),
    };
  }

  /** 列表采集：页内调 PDP 接口补库存/价格/SKU（不新开窗口） */
  async function resolveProductFromCard(card) {
    const basic = extractFromCard(card);
    let product = basic;

    if (basic.productId) {
      try {
        const apiData = await root.MallSyncPageBridge.requestProductById(
          basic.productId,
          basic.platform
        );
        if (apiData && !apiData.error) {
          product = mergeRich(product, apiData);
        }
      } catch {
        // ignore
      }
    }

    if (product.stock == null || !product.skus?.length) {
      try {
        const rich = await root.MallSyncPageBridge.enrichFromProductUrl(
          basic.sourceUrl,
          basic.platform
        );
        product = mergeRich(product, rich);
      } catch {
        // ignore
      }
    }
    return product;
  }

  function ensureRelative(el) {
    if (!el) return;
    if (getComputedStyle(el).position === "static") {
      el.classList.add("mallsync-host-relative");
    }
  }

  function stop(event) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }

  function setAddState(btn, state, label) {
    if (!btn) return;
    btn.classList.remove("is-loading", "is-done", "is-error", "is-collected");
    if (state) btn.classList.add(state);
    const textEl = btn.querySelector(".mallsync-label");
    if (textEl && label) textEl.textContent = label;
  }

  function showCollectToast(text) {
    let toast = document.getElementById("mallsync-collect-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "mallsync-collect-toast";
      document.documentElement.appendChild(toast);
    }
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(showCollectToast.timer);
    showCollectToast.timer = setTimeout(() => {
      toast.hidden = true;
    }, 1800);
  }

  function promptAlreadyCollected(addBtn) {
    setAddState(addBtn, "is-collected", "已采集");
    showCollectToast("已采集");
    setTimeout(() => setAddState(addBtn, "", "Add To Xuzhi Importer"), 1800);
  }

  async function isAlreadyCollected(product) {
    if (!product?.productId && !product?.sourceUrl) return false;
    try {
      const result = await chrome.runtime.sendMessage({
        type: "CHECK_COLLECTED",
        payload: {
          platform: product.platform,
          productId: product.productId,
          sourceUrl: product.sourceUrl,
        },
      });
      return Boolean(result?.ok && result.collected);
    } catch {
      return false;
    }
  }

  async function instantCollect(productOrFactory, addBtn, previewProduct) {
    if (previewProduct && (await isAlreadyCollected(previewProduct))) {
      promptAlreadyCollected(addBtn);
      return { ok: true, collected: true, skipped: true };
    }
    setAddState(addBtn, "is-loading", "Importing...");
    try {
      const product =
        typeof productOrFactory === "function"
          ? await productOrFactory()
          : productOrFactory;
      if (await isAlreadyCollected(product)) {
        promptAlreadyCollected(addBtn);
        return { ok: true, collected: true, skipped: true };
      }
      const result = await chrome.runtime.sendMessage({
        type: "INSTANT_COLLECT",
        payload: product,
        openPopup: true,
      });
      if (result?.ok) {
        setAddState(addBtn, "is-done", "Added");
        setTimeout(() => setAddState(addBtn, "", "Add To Xuzhi Importer"), 1600);
      } else {
        setAddState(addBtn, "is-error", "Failed");
        setTimeout(() => setAddState(addBtn, "", "Add To Xuzhi Importer"), 1800);
      }
      return result;
    } catch (err) {
      setAddState(addBtn, "is-error", "Failed");
      setTimeout(() => setAddState(addBtn, "", "Add To Xuzhi Importer"), 1800);
      return { ok: false, error: err?.message || String(err) };
    }
  }

  function createCardOverlay(card, product) {
    const key = root.MallSyncBatch.productKey(product);
    const overlay = document.createElement("div");
    overlay.className = "mallsync-overlay";
    overlay.innerHTML = `
      <div class="mallsync-topbar">
        <button type="button" class="mallsync-all-btn" title="全选本页">
          <span class="tick">✓</span>
          <span>ALL</span>
        </button>
        <span class="free">Free</span>
      </div>
      <div class="mallsync-main-row">
        <div class="mallsync-check-wrap" title="勾选后批量采集" role="checkbox" tabindex="0">
          <input type="checkbox" class="mallsync-card-check" data-key="${key.replace(/"/g, "&quot;")}" tabindex="-1" />
          <span class="box"></span>
        </div>
        <button type="button" class="mallsync-add-btn">
          <span class="mallsync-label">Add To Xuzhi Importer</span>
        </button>
      </div>
    `;

    const check = overlay.querySelector(".mallsync-card-check");
    const addBtn = overlay.querySelector(".mallsync-add-btn");
    const allBtn = overlay.querySelector(".mallsync-all-btn");

    // 1) 勾选：加入/移出批量队列（不立即入库）
    overlay.querySelector(".mallsync-check-wrap").addEventListener(
      "click",
      async (event) => {
        stop(event);
        const shouldSelect = !overlay.classList.contains("is-checked");
        const seq = String((Number(overlay.dataset.mallsyncSeq) || 0) + 1);
        overlay.dataset.mallsyncSeq = seq;
        overlay.dataset.mallsyncPending = "1";
        check.checked = shouldSelect;
        overlay.classList.toggle("is-checked", shouldSelect);
        try {
          const full = shouldSelect
            ? await resolveProductFromCard(card)
            : { sourceUrl: check.getAttribute("data-key") };
          if (overlay.dataset.mallsyncSeq !== seq) return;
          if (shouldSelect) {
            check.setAttribute("data-key", root.MallSyncBatch.productKey(full));
          }
          const selected = await root.MallSyncBatch.toggleSelect(full, shouldSelect);
          if (overlay.dataset.mallsyncSeq !== seq) return;
          check.checked = selected;
          overlay.classList.toggle("is-checked", selected);
        } catch {
          if (overlay.dataset.mallsyncSeq === seq) {
            check.checked = !shouldSelect;
            overlay.classList.toggle("is-checked", !shouldSelect);
          }
        } finally {
          if (overlay.dataset.mallsyncSeq === seq) {
            delete overlay.dataset.mallsyncPending;
          }
        }
      },
      true
    );

    // 3) Add To Xuzhi Importer：单独即时采集（补全详情后入库，效果在 popup）
    addBtn.addEventListener(
      "click",
      async (event) => {
        stop(event);
        await instantCollect(() => resolveProductFromCard(card), addBtn, extractFromCard(card));
      },
      true
    );

    // ALL：勾选当前页全部可采集卡片
    allBtn.addEventListener(
      "click",
      async (event) => {
        stop(event);
        await selectAllOnPage();
      },
      true
    );

    return overlay;
  }

  async function selectAllOnPage() {
    const products = [];
    for (const card of collectListCards()) {
      if (shouldSkipCard(card)) continue;
      const basic = extractFromCard(card);
      if (!basic.productId && !basic.title) continue;
      products.push(await resolveProductFromCard(card));
    }
    await root.MallSyncBatch.selectMany(products);
    document.querySelectorAll(".mallsync-overlay").forEach((overlay) => {
      const check = overlay.querySelector(".mallsync-card-check");
      if (!check) return;
      check.checked = true;
      overlay.classList.add("is-checked");
    });
  }

  function injectIntoCard(card) {
    if (!card || card.nodeType !== 1) return;

    if (card.getAttribute(MARK) === "1") {
      if (card.querySelector(":scope > .mallsync-overlay")) return;
      card.removeAttribute(MARK);
      card.querySelectorAll(".mallsync-overlay").forEach((n) => n.remove());
    }

    if (shouldSkipCard(card)) {
      card.setAttribute(SKIP, "1");
      card.setAttribute(MARK, "1");
      return;
    }

    const link = findProductLink(card);
    if (!link) return;

    const product = extractFromCard(card);
    if (!product.productId && !product.title) return;

    ensureRelative(card);
    const overlay = createCardOverlay(card, product);
    card.insertBefore(overlay, card.firstChild);
    card.setAttribute(MARK, "1");
  }

  function collectListCards() {
    const platform = root.MallSyncPlatforms.detectPlatform();
    if (!platform) return [];

    const selectors = [
      '[class*="search-item-card"]',
      '[class*="product-card"]',
      '[class*="ProductCard"]',
      '[class*="list--gallery"] > div',
      '[class*="list--list"] > div',
      '[class*="card--outWrapper"]',
      '[data-product-id]',
      ".organic-gallery-offer-outter",
      ".organic-list-offer-outter",
      '[class*="gallery-offer"]',
      '[class*="list-item"]',
      ".offer-list-row",
      ".mojar-element-card",
      '[class*="offer-card"]',
      '[class*="card-container"]',
      "div[data-offerid]",
    ];

    const set = new Set();
    for (const selector of selectors) {
      document.querySelectorAll(selector).forEach((el) => set.add(el));
    }

    document
      .querySelectorAll("a[href*='/item/'], a[href*='/offer/'], a[href*='product-detail']")
      .forEach((a) => {
        const card =
          a.closest("li, article, [class*='card'], [class*='item'], [class*='offer']") ||
          a.parentElement;
        if (card) set.add(card);
      });

    return [...set].filter((card) => {
      if (
        platform.isProductPage &&
        card.querySelector("h1") &&
        card.getBoundingClientRect().height > 500
      ) {
        const links = card.querySelectorAll("a[href*='/item/'], a[href*='/offer/']");
        if (links.length <= 1) return false;
      }
      return !!findProductLink(card);
    });
  }

  function injectListButtons() {
    for (const card of collectListCards()) {
      try {
        injectIntoCard(card);
      } catch (err) {
        console.warn("[MallSync] inject card failed", err);
      }
    }
    root.MallSyncBatch.syncCardCheckboxes();
  }

  function findDetailTitleEl() {
    const platform = root.MallSyncPlatforms.detectPlatform();
    const candidates = [
      'h1[data-pl="product-title"]',
      '[data-pl="product-title"]',
      "h1.product-title",
      '[class*="product-title"]',
      '[class*="ProductTitle"]',
      '[class*="title-text"]',
      '[class*="offer-title"]',
      "h1[class*='title']",
      "h1",
    ];
    if (platform?.id === "alibaba") {
      candidates.unshift("h1[data-testid='ui-module-title']", '[class*="module-title"]');
    }
    for (const selector of candidates) {
      const el = document.querySelector(selector);
      if (!el) continue;
      if ((el.textContent || "").trim().length >= 4) return el;
    }
    return null;
  }

  function injectDetailButton() {
    const platform = root.MallSyncPlatforms.detectPlatform();
    if (!platform?.isProductPage) {
      document.getElementById("mallsync-detail-bar")?.remove();
      return;
    }

    // Bundle 详情页不显示采集按钮
    if (isBundlePage()) {
      document.getElementById("mallsync-detail-bar")?.remove();
      return;
    }

    const titleEl = findDetailTitleEl();
    if (!titleEl) return;

    const existing = document.getElementById("mallsync-detail-bar");
    if (existing && existing.previousElementSibling === titleEl) return;
    if (existing) existing.remove();

    const fallbackProduct = {
      platform: platform.id,
      productId: root.MallSyncPlatforms.extractProductId(platform.id),
      title: (titleEl.textContent || "").trim(),
      sourceUrl: location.href,
      images: [],
      price: null,
      currency: platform.id === "1688" ? "CNY" : "USD",
    };

    async function resolveDetailProduct() {
      const latest = await root.MallSyncExtractors.extractCurrentProductAsync({
        forceEnrich: true,
      });
      return latest.ok ? latest.product : fallbackProduct;
    }

    const bar = document.createElement("div");
    bar.id = "mallsync-detail-bar";
    bar.innerHTML = `
      <div class="mallsync-main-row detail">
        <div class="mallsync-check-wrap" title="勾选后批量采集" role="checkbox" tabindex="0">
          <input type="checkbox" class="mallsync-card-check" data-key="" tabindex="-1" />
          <span class="box"></span>
        </div>
        <button type="button" class="mallsync-add-btn">
          <span class="mallsync-label">Add To Xuzhi Importer</span>
        </button>
      </div>
    `;

    const key = root.MallSyncBatch.productKey(fallbackProduct);
    const check = bar.querySelector(".mallsync-card-check");
    const addBtn = bar.querySelector(".mallsync-add-btn");
    check.setAttribute("data-key", key);

    bar.querySelector(".mallsync-check-wrap").addEventListener(
      "click",
      async (event) => {
        stop(event);
        const shouldSelect = !bar.classList.contains("is-checked");
        const seq = String((Number(bar.dataset.mallsyncSeq) || 0) + 1);
        bar.dataset.mallsyncSeq = seq;
        bar.dataset.mallsyncPending = "1";
        check.checked = shouldSelect;
        bar.classList.toggle("is-checked", shouldSelect);
        try {
          const full = shouldSelect
            ? await resolveDetailProduct()
            : { sourceUrl: check.getAttribute("data-key") };
          if (bar.dataset.mallsyncSeq !== seq) return;
          if (shouldSelect) {
            check.setAttribute("data-key", root.MallSyncBatch.productKey(full));
          }
          const selected = await root.MallSyncBatch.toggleSelect(full, shouldSelect);
          if (bar.dataset.mallsyncSeq !== seq) return;
          check.checked = selected;
          bar.classList.toggle("is-checked", selected);
        } catch {
          if (bar.dataset.mallsyncSeq === seq) {
            check.checked = !shouldSelect;
            bar.classList.toggle("is-checked", !shouldSelect);
          }
        } finally {
          if (bar.dataset.mallsyncSeq === seq) {
            delete bar.dataset.mallsyncPending;
          }
        }
      },
      true
    );

    addBtn.addEventListener(
      "click",
      async (event) => {
        stop(event);
        await instantCollect(resolveDetailProduct, addBtn, fallbackProduct);
      },
      true
    );

    root.MallSyncBatch.isSelected(fallbackProduct).then((selected) => {
      if (bar.dataset.mallsyncPending === "1") return;
      check.checked = selected;
      bar.classList.toggle("is-checked", selected);
    });

    titleEl.insertAdjacentElement("afterend", bar);
  }

  function scanAll() {
    injectListButtons();
    injectDetailButton();
  }

  let scheduled = false;
  function scheduleScan() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      scanAll();
    });
  }

  function startObserver() {
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.addedNodes?.length) {
          scheduleScan();
          break;
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
    setInterval(scanAll, 2000);
  }

  root.MallSyncInject = {
    scanAll,
    startObserver,
    isChoiceCard,
    shouldSkipCard,
    isBundlePage,
    selectAllOnPage,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);

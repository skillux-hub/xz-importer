(function (root) {
  const Shop = root.MallSyncAlibabaShop;
  if (!Shop) {
    console.warn("[MallSync] alibaba-shop helper missing");
    return;
  }

  const STATE = {
    running: false,
    abort: false,
  };

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function setStatus(text, kind = "") {
    const el = document.getElementById("mallsync-supplier-status");
    if (!el) return;
    el.textContent = text || "";
    el.dataset.kind = kind;
  }

  function setBusy(busy) {
    STATE.running = busy;
    document.querySelectorAll("#mallsync-supplier-panel button").forEach((btn) => {
      if (btn.id === "mallsync-supplier-stop") {
        btn.hidden = !busy;
        return;
      }
      btn.disabled = busy;
    });
  }

  async function fetchHtml(url) {
    try {
      const local = await fetch(url, {
        credentials: "include",
        headers: { Accept: "text/html,application/xhtml+xml" },
      });
      const text = await local.text();
      if (local.ok && text && !Shop.isCaptchaHtml(text)) {
        return { ok: true, url: local.url || url, text };
      }
    } catch {
      // CORS 或页面拦截时改走扩展后台抓取
    }

    const remote = await chrome.runtime.sendMessage({
      type: "FETCH_HTML",
      url,
    });
    if (!remote?.ok) {
      return { ok: false, error: remote?.error || "抓取失败", text: remote?.text || "" };
    }
    return remote;
  }

  function mergeProducts(target, items) {
    let added = 0;
    for (const item of items || []) {
      const key = item.productId || item.sourceUrl;
      if (!key || target.has(key)) continue;
      target.set(key, item);
      added += 1;
    }
    return added;
  }

  async function collectSupplierProducts({ allPages = true, onProgress } = {}) {
    const shop = Shop.detectShop();
    if (!shop) throw new Error("当前页不是 Alibaba 供应商店铺");

    const first = Shop.parseShopDocument(document, location.href);
    if (first.captcha) throw new Error("当前页被验证码拦截，请先完成验证再导出");

    const bag = new Map();
    mergeProducts(bag, first.products);
    const supplier = first.supplier;
    onProgress?.({
      page: Shop.currentListPage(location.href),
      totalPages: first.pagination.totalPages || 1,
      count: bag.size,
      supplier,
    });

    if (!allPages) {
      return { supplier, products: [...bag.values()], pages: 1, partial: false };
    }

    let knownTotalPages = first.pagination.totalPages > 1 ? first.pagination.totalPages : 0;
    const maxPages = 320;
    let emptyStreak = 0;
    let pages = 1;
    let partial = false;
    let captchaHit = false;

    // 始终从第 1 页扫到末页，避免用户停在中间页时漏导
    for (let page = 1; page <= maxPages; page++) {
      if (STATE.abort) {
        partial = true;
        break;
      }

      const pageUrl = Shop.buildListPageUrl(page, location.href);
      let parsed;
      if (
        page === Shop.currentListPage(location.href) &&
        pageUrl.split("?")[0] === location.href.split("?")[0]
      ) {
        parsed = first;
      } else {
        onProgress?.({
          page,
          totalPages: knownTotalPages || "?",
          count: bag.size,
          supplier,
          fetching: true,
        });
        await sleep(650);
        const fetched = await fetchHtml(pageUrl);
        if (!fetched.ok) {
          partial = true;
          break;
        }
        parsed = Shop.parseShopHtml(fetched.text, pageUrl);
        if (parsed.captcha) {
          captchaHit = true;
          partial = true;
          break;
        }
      }

      const before = bag.size;
      mergeProducts(bag, parsed.products);
      pages = page;
      if (parsed.pagination.totalPages > 1) {
        knownTotalPages = Math.max(knownTotalPages, parsed.pagination.totalPages);
      }
      onProgress?.({
        page,
        totalPages: knownTotalPages || "?",
        count: bag.size,
        supplier: parsed.supplier?.name ? parsed.supplier : supplier,
      });

      if (bag.size === before) emptyStreak += 1;
      else emptyStreak = 0;

      if (knownTotalPages && page >= knownTotalPages) break;
      if (emptyStreak >= 2 && page > 1) break;
      if (!parsed.products.length && page > 1) break;
    }

    return {
      supplier,
      products: [...bag.values()],
      pages,
      partial: partial || captchaHit,
      captchaHit,
    };
  }

  function filenameBase(supplier) {
    const shop = supplier?.subdomain || Shop.detectShop()?.subdomain || "supplier";
    return `alibaba-supplier-${shop}-${Shop.stamp()}`;
  }

  async function exportSupplier({ allPages, format }) {
    if (STATE.running) return;
    STATE.abort = false;
    setBusy(true);
    setStatus(allPages ? "正在抓取供应商商品…" : "正在导出本页…");

    try {
      const result = await collectSupplierProducts({
        allPages,
        onProgress: ({ page, totalPages, count, fetching }) => {
          setStatus(
            `${fetching ? "抓取" : "已解析"}第 ${page}/${totalPages || "?"} 页，累计 ${count} 件`
          );
        },
      });

      if (!result.products.length) {
        throw new Error("没有解析到可导出的商品");
      }

      const base = filenameBase(result.supplier);
      if (format === "json") {
        Shop.downloadText(
          `${base}.json`,
          JSON.stringify(
            {
              supplier: result.supplier,
              exportedAt: new Date().toISOString(),
              count: result.products.length,
              products: result.products,
            },
            null,
            2
          ),
          "application/json;charset=utf-8"
        );
      } else {
        Shop.downloadText(
          `${base}.csv`,
          Shop.productsToCsv(result.products, result.supplier),
          "text/csv;charset=utf-8"
        );
      }

      setStatus(`已导出 ${result.products.length} 件，正在全部入库…`);
      const bulk = await chrome.runtime.sendMessage({
        type: "BULK_COLLECT",
        payload: result.products,
      });
      const extra = bulk?.ok
        ? `，入库成功 ${bulk.okCount}，失败 ${bulk.failCount}`
        : `，入库失败：${bulk?.error || "未知错误"}`;

      const warn = result.captchaHit
        ? "。后续分页触发验证码，已处理当前拿到的商品"
        : result.partial
          ? "。部分分页未完成"
          : "";
      const collectFailed = !bulk?.ok || bulk.failCount > 0;
      setStatus(
        `已导出 ${result.products.length} 件${extra}${warn}`,
        result.partial || collectFailed ? "warn" : "ok"
      );
      return { ...result, collect: bulk };
    } catch (err) {
      setStatus(err?.message || String(err), "error");
      return { ok: false, error: err?.message || String(err) };
    } finally {
      setBusy(false);
    }
  }

  function mount() {
    document.getElementById("mallsync-supplier-panel")?.remove();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "EXPORT_SUPPLIER") return false;
    exportSupplier({
      allPages: message.allPages !== false,
      format: message.format || "csv",
    })
      .then((result) => sendResponse({ ok: !result?.error, ...result }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  });

  root.MallSyncSupplierExport = {
    mount,
    exportSupplier,
    collectSupplierProducts,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);

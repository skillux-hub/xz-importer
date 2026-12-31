(function (root) {
  let cachedProduct = null;

  function ensurePanel() {
    if (document.getElementById("mallsync-root")) return;

    const rootEl = document.createElement("div");
    rootEl.id = "mallsync-root";
    rootEl.innerHTML = `
      <div id="mallsync-panel">
        <h3>Xuzhi Importer 采集</h3>
        <p class="meta" id="mallsync-platform">检测中…</p>
        <div id="mallsync-preview">
          <img id="mallsync-thumb" alt="商品图" />
          <div>
            <div class="title" id="mallsync-title">打开商品详情页后可采集</div>
            <div class="price" id="mallsync-price"></div>
          </div>
        </div>
        <div id="mallsync-actions">
          <button type="button" class="secondary" id="mallsync-refresh">重新识别</button>
          <button type="button" class="secondary" id="mallsync-copy">复制 JSON</button>
        </div>
        <button type="button" id="mallsync-sync">采集入库</button>
        <div id="mallsync-status"></div>
      </div>
      <button type="button" id="mallsync-fab" title="Xuzhi Importer">同步</button>
    `;
    document.documentElement.appendChild(rootEl);

    const panel = rootEl.querySelector("#mallsync-panel");
    const fab = rootEl.querySelector("#mallsync-fab");
    const status = rootEl.querySelector("#mallsync-status");

    fab.addEventListener("click", () => {
      panel.classList.toggle("open");
      if (panel.classList.contains("open")) refreshPreview();
    });

    rootEl.querySelector("#mallsync-refresh").addEventListener("click", () => {
      refreshPreview(true);
    });

    rootEl.querySelector("#mallsync-copy").addEventListener("click", async () => {
      if (!cachedProduct) {
        setStatus("暂无可复制数据", "error");
        return;
      }
      try {
        await navigator.clipboard.writeText(JSON.stringify(cachedProduct, null, 2));
        setStatus("已复制商品 JSON", "ok");
      } catch {
        setStatus("复制失败，请检查剪贴板权限", "error");
      }
    });

    rootEl.querySelector("#mallsync-sync").addEventListener("click", async () => {
      if (!cachedProduct) {
        setStatus("请先识别商品", "error");
        return;
      }
      setStatus("正在同步…");
      const syncBtn = rootEl.querySelector("#mallsync-sync");
      syncBtn.disabled = true;
      try {
        const result = await chrome.runtime.sendMessage({
          type: "SYNC_PRODUCT",
          payload: cachedProduct,
        });
        if (result?.ok) {
          setStatus(result.message || "同步成功", "ok");
        } else {
          setStatus(result?.error || "同步失败", "error");
        }
      } catch (err) {
        setStatus(err?.message || "扩展通信失败", "error");
      } finally {
        syncBtn.disabled = false;
      }
    });

    function setStatus(message, kind = "") {
      status.textContent = message || "";
      status.className = kind;
    }

    root.MallSyncPanel = {
      open() {
        panel.classList.add("open");
        refreshPreview();
      },
      setStatus,
      getProduct: () => cachedProduct,
    };
  }

  function refreshPreview(force) {
    ensurePanel();
    const platform = root.MallSyncPlatforms.detectPlatform();
    const platformEl = document.getElementById("mallsync-platform");
    const titleEl = document.getElementById("mallsync-title");
    const priceEl = document.getElementById("mallsync-price");
    const thumbEl = document.getElementById("mallsync-thumb");
    const status = document.getElementById("mallsync-status");

    if (!platform) {
      platformEl.textContent = "当前站点不支持";
      return;
    }

    platformEl.textContent = `${platform.name}${
      platform.isProductPage ? " · 商品页" : " · 请打开商品详情"
    }`;

    const result = root.MallSyncExtractors.extractCurrentProduct();
    if (!result.ok) {
      cachedProduct = null;
      titleEl.textContent = result.error;
      priceEl.textContent = "";
      thumbEl.removeAttribute("src");
      if (force) status.textContent = result.error;
      return;
    }

    cachedProduct = result.product;
    titleEl.textContent = result.product.title || "未命名商品";
    const price = result.product.price;
    priceEl.textContent =
      price != null
        ? `${result.product.currency || ""} ${price}${
            result.product.skus?.length ? ` · ${result.product.skus.length} SKU` : ""
          }`
        : "价格未识别";
    const thumb = root.MallSyncBatch?.normalizeImageUrl
      ? root.MallSyncBatch.normalizeImageUrl(result.product.images?.[0] || "")
      : result.product.images?.[0] || "";
    if (thumb) {
      thumbEl.src = thumb;
    } else {
      thumbEl.removeAttribute("src");
    }
    if (force) status.textContent = "已重新识别";
  }

  root.MallSyncPanelBoot = {
    ensurePanel,
    refreshPreview,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);

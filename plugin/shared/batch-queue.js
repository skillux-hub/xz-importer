(function (root) {
  const STORAGE_KEY = "mallsync_batch_queue";
  const IMPORT_KEY = "mallsync_import_status";

  function productKey(product) {
    return (
      product?.sourceUrl ||
      `${product?.platform || ""}:${product?.productId || product?.title || ""}`
    );
  }

  function normalizeImageUrl(src) {
    let value = String(src || "").trim();
    if (!value) return "";
    if (value.startsWith("//")) value = `https:${value}`;
    try {
      const url = new URL(value);
      if (url.protocol === "http:" || url.protocol === "https:") return url.href;
    } catch {
      return "";
    }
    return "";
  }

  function withNormalizedImages(product) {
    if (!product || typeof product !== "object") return product;
    const images = Array.isArray(product.images)
      ? [...new Set(product.images.map(normalizeImageUrl).filter(Boolean))]
      : [];
    return { ...product, images };
  }

  async function loadQueue() {
    const data = await chrome.storage.local.get({ [STORAGE_KEY]: [] });
    const items = Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
    return items.map(withNormalizedImages);
  }

  async function saveQueue(items) {
    items = (Array.isArray(items) ? items : []).map(withNormalizedImages);
    await chrome.storage.local.set({ [STORAGE_KEY]: items });
    try {
      const count = items.length;
      await chrome.action.setBadgeText({ text: count ? String(count) : "" });
      await chrome.action.setBadgeBackgroundColor({ color: "#f97316" });
    } catch {
      // action API may be unavailable in some contexts
    }
    return items;
  }

  async function isSelected(product) {
    const key = productKey(product);
    const queue = await loadQueue();
    return queue.some((item) => productKey(item) === key);
  }

  async function toggleSelect(product, force) {
    const key = productKey(product);
    const queue = await loadQueue();
    const idx = queue.findIndex((item) => productKey(item) === key);
    const shouldSelect = force == null ? idx < 0 : !!force;

    let next;
    if (shouldSelect) {
      if (idx >= 0) {
        next = queue.map((item, i) => (i === idx ? { ...item, ...product } : item));
      } else {
        next = [...queue, { ...product, selectedAt: new Date().toISOString() }];
      }
    } else {
      next = queue.filter((item) => productKey(item) !== key);
    }
    await saveQueue(next);
    return shouldSelect;
  }

  async function selectMany(products) {
    const queue = await loadQueue();
    const map = new Map(queue.map((item) => [productKey(item), item]));
    for (const product of products) {
      map.set(productKey(product), {
        ...product,
        selectedAt: new Date().toISOString(),
      });
    }
    await saveQueue([...map.values()]);
    return map.size;
  }

  async function clearQueue() {
    await saveQueue([]);
  }

  async function setImportStatus(status) {
    await chrome.storage.local.set({
      [IMPORT_KEY]: status
        ? { ...status, updatedAt: Date.now() }
        : null,
    });
  }

  async function getImportStatus() {
    const data = await chrome.storage.local.get({ [IMPORT_KEY]: null });
    return data[IMPORT_KEY];
  }

  function syncCardCheckboxes() {
    loadQueue().then((queue) => {
      const keys = new Set(queue.map(productKey));
      document.querySelectorAll(".mallsync-card-check").forEach((input) => {
        const host = input.closest(".mallsync-overlay, #mallsync-detail-bar");
        if (host?.dataset.mallsyncPending === "1") return;
        const key = input.getAttribute("data-key");
        input.checked = keys.has(key);
        host?.classList.toggle("is-checked", input.checked);
      });
    });
  }

  root.MallSyncBatch = {
    STORAGE_KEY,
    IMPORT_KEY,
    productKey,
    normalizeImageUrl,
    loadQueue,
    saveQueue,
    clearQueue,
    toggleSelect,
    selectMany,
    isSelected,
    setImportStatus,
    getImportStatus,
    syncCardCheckboxes,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);

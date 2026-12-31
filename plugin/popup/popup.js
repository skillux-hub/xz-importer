const Batch = globalThis.MallSyncBatch;

const els = {
  hint: document.getElementById("page-hint"),
  list: document.getElementById("batch-list"),
  bulk: document.getElementById("btn-bulk"),
  empty: document.getElementById("btn-empty"),
  exportSupplier: document.getElementById("btn-export-supplier"),
  importing: document.getElementById("importing"),
  importingText: document.getElementById("importing-text"),
};

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function showImporting(text = "Importing...") {
  els.importing.hidden = false;
  els.importingText.textContent = text;
}

function hideImporting() {
  els.importing.hidden = true;
}

async function loadActiveTabHint() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) {
    els.hint.textContent = "无活动标签页";
    return;
  }
  try {
    els.hint.textContent = new URL(tab.url).hostname;
  } catch {
    els.hint.textContent = tab.url;
  }
}

async function renderQueue() {
  const queue = await Batch.loadQueue();
  if (!queue.length) {
    els.list.innerHTML = `<div class="ms-empty">在列表页勾选商品后，可在此批量采集<br/>点 Add To Xuzhi Importer 可单独即时采集</div>`;
    els.bulk.disabled = true;
    return;
  }

  els.bulk.disabled = false;
  els.list.innerHTML = queue
    .map((item) => {
      const key = escapeHtml(Batch.productKey(item));
      const img = escapeHtml(Batch.normalizeImageUrl(item.images?.[0] || ""));
      const title = escapeHtml(item.title || "未命名商品");
      return `<div class="ms-item" data-key="${key}">
        <input type="checkbox" checked data-uncheck="${key}" />
        ${img ? `<img src="${img}" alt="" />` : `<img alt="" />`}
        <div class="title" title="${title}">${title}</div>
        <button type="button" class="remove" data-remove="${key}" title="移除">×</button>
      </div>`;
    })
    .join("");
}

els.list.addEventListener("click", async (event) => {
  const removeKey = event.target.closest("[data-remove]")?.dataset.remove;
  if (removeKey) {
    const next = (await Batch.loadQueue()).filter(
      (item) => Batch.productKey(item) !== removeKey
    );
    await Batch.saveQueue(next);
    await renderQueue();
  }
});

els.list.addEventListener("change", async (event) => {
  const input = event.target.closest("[data-uncheck]");
  if (!input || input.checked) return;
  const key = input.dataset.uncheck;
  const next = (await Batch.loadQueue()).filter(
    (item) => Batch.productKey(item) !== key
  );
  await Batch.saveQueue(next);
  await renderQueue();
});

els.empty.addEventListener("click", async () => {
  await Batch.clearQueue();
  await renderQueue();
});

els.exportSupplier?.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    els.hint.textContent = "没有活动标签页";
    return;
  }
  els.exportSupplier.disabled = true;
  els.hint.textContent = "正在导入当前供应商所有商品…";
  try {
    const result = await chrome.tabs.sendMessage(tab.id, {
      type: "EXPORT_SUPPLIER",
      allPages: true,
      format: "csv",
    });
    const collect = result?.collect;
    els.hint.textContent = result?.error
      ? result.error
      : `已导入 ${result?.products?.length || 0} 件，入库成功 ${collect?.okCount ?? 0}，失败 ${collect?.failCount ?? 0}`;
  } catch {
    els.hint.textContent = "请先打开 Alibaba 供应商店铺商品列表页";
  } finally {
    els.exportSupplier.disabled = false;
  }
});

els.bulk.addEventListener("click", async () => {
  const queue = await Batch.loadQueue();
  if (!queue.length) return;

  els.bulk.disabled = true;
  showImporting(`Importing... 0/${queue.length}`);

  const result = await chrome.runtime.sendMessage({
    type: "BULK_COLLECT",
    payload: queue,
  });

  hideImporting();
  els.bulk.disabled = false;

  if (result?.ok) {
    await Batch.clearQueue();
    await renderQueue();
    els.hint.textContent = `批量完成：成功 ${result.okCount}，失败 ${result.failCount}`;
  } else {
    els.hint.textContent = result?.error || "批量采集失败";
  }
});

async function applyImportStatus(status) {
  if (status?.active) {
    showImporting(status.text || "Importing...");
  } else {
    hideImporting();
    if (status?.done) {
      els.hint.textContent = status.text || (status.ok ? "采集成功" : "采集失败");
      await renderQueue();
    }
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[Batch.STORAGE_KEY]) renderQueue();
  if (changes[Batch.IMPORT_KEY]) {
    applyImportStatus(changes[Batch.IMPORT_KEY].newValue);
  }
});

await loadActiveTabHint();
await renderQueue();
await applyImportStatus(await Batch.getImportStatus());

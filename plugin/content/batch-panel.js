(function (root) {
  // 页面侧不再渲染悬浮窗；仅复用 shared/batch-queue 的存储能力，并在勾选变化时刷新勾选态。
  if (!root.MallSyncBatch) {
    console.warn("[MallSync] batch-queue missing");
    return;
  }

  const originalSave = root.MallSyncBatch.saveQueue;
  root.MallSyncBatch.saveQueue = async function (items) {
    const next = await originalSave(items);
    root.MallSyncBatch.syncCardCheckboxes();
    return next;
  };

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[root.MallSyncBatch.STORAGE_KEY]) {
      root.MallSyncBatch.syncCardCheckboxes();
    }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);

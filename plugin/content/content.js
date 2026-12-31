(function () {
  const { detectPlatform } = globalThis.MallSyncPlatforms;
  const { scanAll, startObserver } = globalThis.MallSyncInject;

  function boot() {
    const platform = detectPlatform();
    if (!platform) return;

    scanAll();
    startObserver();
    document.getElementById("mallsync-supplier-panel")?.remove();

    chrome.runtime.sendMessage({
      type: "CONTENT_READY",
      payload: {
        platform: platform.id,
        isProductPage: platform.isProductPage,
        url: location.href,
      },
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "EXTRACT_PRODUCT") {
      globalThis.MallSyncExtractors.extractCurrentProductAsync({ forceEnrich: true })
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true;
    }

    if (message?.type === "RESCAN_BUTTONS") {
      scanAll();
      document.getElementById("mallsync-supplier-panel")?.remove();
      sendResponse({ ok: true });
      return true;
    }

    return false;
  });

  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      document.getElementById("mallsync-detail-bar")?.remove();
      document.querySelectorAll("[data-mallsync-injected]").forEach((el) => {
        el.removeAttribute("data-mallsync-injected");
        el.removeAttribute("data-mallsync-skip");
      });
      document.querySelectorAll(".mallsync-overlay").forEach((el) => el.remove());
      document.getElementById("mallsync-supplier-panel")?.remove();
      scanAll();
    }
  }, 1000);
})();

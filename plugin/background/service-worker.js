import { getSettings, pushHistory } from "../shared/storage.js";
import {
  isCaptchaHtml,
  looksLikeHtml,
  looksLikeUrl,
  offerImagesFromJson,
  offerMoqFromJson,
  offerUnitPriceFromJson,
  offerMinPriceFromJson,
  offerStoreFromJson,
  parseAlibabaDetailHtml,
  parseDescApiText,
  stripSkippedDescriptionModules,
  uniqueImageUrls,
  excludeImageUrls,
  extractHtmlImageUrls,
} from "../shared/alibaba-detail.js";

const STORAGE_KEY = "mallsync_batch_queue";
const IMPORT_KEY = "mallsync_import_status";

chrome.runtime.onInstalled.addListener(() => {
  console.log("[MallSync] installed");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "SYNC_PRODUCT" || message?.type === "INSTANT_COLLECT") {
    handleInstantCollect(message.payload, { openPopup: message?.type === "INSTANT_COLLECT" || message?.openPopup })
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (message?.type === "BULK_COLLECT") {
    handleBulkCollect(message.payload || [])
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (message?.type === "CHECK_COLLECTED") {
    checkCollected(message.payload || {})
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, collected: false, error: err?.message || String(err) }));
    return true;
  }

  if (message?.type === "TEST_API") {
    testApi()
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (message?.type === "GET_TAB_PRODUCT") {
    extractFromActiveTab()
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (message?.type === "OPEN_POPUP") {
    tryOpenPopup().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message?.type === "MAIN_COLLECT_PRODUCT") {
    runMainWorldCollect(sender.tab?.id, message.productId, message.action || "byId")
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (message?.type === "FETCH_HTML") {
    fetchHtml(message.url)
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  return false;
});

function allowedFetchHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return (
    /(^|\.)alibaba\.com$/.test(host) ||
    /(^|\.)aliexpress\.com$/.test(host) ||
    /(^|\.)aliexpress\.us$/.test(host) ||
    /(^|\.)aliexpress\.ru$/.test(host) ||
    /(^|\.)1688\.com$/.test(host) ||
    /(^|\.)alicdn\.com$/.test(host)
  );
}

async function fetchHtml(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || ""), "https://www.alibaba.com/");
  } catch {
    return { ok: false, error: "无效链接" };
  }
  if (!allowedFetchHost(url.hostname)) {
    return { ok: false, error: "仅允许抓取已支持的商品站点" };
  }

  const response = await fetch(url.href, {
    credentials: "include",
    headers: {
      Accept: "text/html,application/xhtml+xml,application/json,*/*",
    },
  });
  const text = await response.text();
  return {
    ok: response.ok,
    status: response.status,
    url: response.url,
    text,
    error: response.ok ? undefined : `HTTP ${response.status}`,
  };
}

async function fetchOfferPayload(productId) {
  if (!productId) return null;
  try {
    const result = await fetchHtml(
      `https://open-s.alibaba.com/openservice/productOfferResultViewService?productId=${encodeURIComponent(
        productId
      )}`
    );
    if (!result.ok || !result.text) return null;
    return JSON.parse(result.text);
  } catch {
    return null;
  }
}

async function fetchOfferImages(productId) {
  const data = await fetchOfferPayload(productId);
  return data ? offerImagesFromJson(data, productId) : [];
}

async function fetchOfferStore(productId) {
  const data = await fetchOfferPayload(productId);
  return data ? offerStoreFromJson(data, productId) : null;
}

function mergeStore(current, next) {
  if (!current && !next) return null;
  return {
    name: current?.name || next?.name || "",
    id: current?.id || next?.id || "",
    url: current?.url || next?.url || "",
    subdomain: current?.subdomain || next?.subdomain || "",
  };
}

async function fetchAlibabaDescription(productId) {
  if (!productId) return "";
  const urls = [
    `https://www.alibaba.com/event/app/mainAction/desc.htm?detailId=${encodeURIComponent(productId)}&language=en_US`,
    `https://www.alibaba.com/event/app/mainAction/desc.htm?detailId=${encodeURIComponent(productId)}&language=`,
  ];
  for (const url of urls) {
    try {
      const result = await fetchHtml(url);
      const html = parseDescApiText(result.text);
      if (html) return html;
    } catch {
      // try next
    }
  }
  return "";
}

async function fetchAlibabaDetail(product) {
  const urls = [];
  if (product?.sourceUrl) urls.push(product.sourceUrl);
  if (product?.productId) {
    urls.push(`https://www.alibaba.com/product-detail/x_${product.productId}.html`);
    urls.push(`https://www.alibaba.com/product-detail/_${product.productId}.html`);
  }
  for (const url of [...new Set(urls)]) {
    try {
      const result = await fetchHtml(url);
      if (!result.ok || !result.text || isCaptchaHtml(result.text)) continue;
      const parsed = parseAlibabaDetailHtml(result.text);
      if (parsed.images.length || parsed.description || parsed.store) return parsed;
    } catch {
      // try next
    }
  }
  return { images: [], description: "", specs: [], store: null };
}

async function resolveDescriptionHtml(description) {
  const raw = String(description || "").trim();
  if (!raw) return "";
  if (looksLikeHtml(raw)) return stripSkippedDescriptionModules(raw);
  if (!looksLikeUrl(raw) && !raw.startsWith("//")) return raw;
  try {
    const result = await fetchHtml(raw.startsWith("//") ? `https:${raw}` : raw);
    if (!result.ok || !result.text || isCaptchaHtml(result.text)) return raw;
    const apiHtml = parseDescApiText(result.text);
    if (apiHtml) return apiHtml;
    return stripSkippedDescriptionModules(result.text);
  } catch {
    return raw;
  }
}

async function enrichProductForCollect(rawProduct) {
  const product = { ...(rawProduct || {}) };
  const platform = String(product.platform || "").toLowerCase();
  const productId = String(product.productId || product.source_product_id || "");

  if (platform === "alibaba" && productId) {
    const [offerData, apiDescription, detail] = await Promise.all([
      fetchOfferPayload(productId),
      looksLikeHtml(product.description) ? Promise.resolve("") : fetchAlibabaDescription(productId),
      fetchAlibabaDetail(product),
    ]);
    const offerImages = offerData ? offerImagesFromJson(offerData, productId) : [];
    const description =
      (looksLikeHtml(product.description) && product.description) ||
      apiDescription ||
      detail.description ||
      product.description ||
      "";
    product.description = await resolveDescriptionHtml(description);
    product.images = excludeImageUrls(
      [...(detail.images || []), ...offerImages, ...(product.images || [])],
      [...(detail.descImages || []), ...extractHtmlImageUrls(product.description)]
    ).slice(0, 30);
    if (detail.specs?.length && !product.specs?.length) product.specs = detail.specs;
    if (detail.title && !product.title) product.title = detail.title;
    const offerPrice = offerData ? offerUnitPriceFromJson(offerData, productId) : null;
    if (offerPrice != null) product.price = offerPrice;
    const offerMinPrice = offerData ? offerMinPriceFromJson(offerData, productId) : null;
    if (offerMinPrice != null) product.minPrice = offerMinPrice;
    const offerMoq = offerData ? offerMoqFromJson(offerData, productId) : null;
    if (product.moq == null && (detail.moq != null || offerMoq?.moq != null)) {
      product.moq = detail.moq ?? offerMoq.moq;
    }
    if (!product.moqText && (detail.moqText || offerMoq?.moqText)) {
      product.moqText = detail.moqText || offerMoq.moqText;
    }
    product.store = mergeStore(
      product.store,
      mergeStore(detail.store, offerData ? offerStoreFromJson(offerData, productId) : null)
    );
  } else {
    product.description = await resolveDescriptionHtml(product.description || "");
    product.images = excludeImageUrls(product.images || [], extractHtmlImageUrls(product.description)).slice(0, 30);
  }

  return product;
}

/** CSP 安全：用 chrome.scripting 在页面 MAIN 世界执行采集（绕过 script src 注入拦截） */
async function runMainWorldCollect(tabId, productId, action = "byId") {
  if (!tabId) return { ok: false, error: "no tab" };
  await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    files: ["content/main-collector.js"],
  });
  const [{ result } = {}] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: async (pid, act) => {
      const api = window.__MALLSYNC_COLLECTOR__;
      if (!api) return { error: "collector missing" };
      if (act === "page") return api.collectFromPage();
      return api.collectByProductId(pid);
    },
    args: [productId || "", action],
  });
  if (!result || result.error) {
    return { ok: false, error: result?.error || "empty", data: result };
  }
  return { ok: true, data: result };
}

async function setImportStatus(status) {
  await chrome.storage.local.set({
    [IMPORT_KEY]: status
      ? { ...status, updatedAt: Date.now() }
      : null,
  });
}

async function tryOpenPopup() {
  try {
    if (chrome.action?.openPopup) {
      await chrome.action.openPopup();
    }
  } catch {
    // 部分环境不允许自动打开 popup，用户可点扩展图标查看
  }
}

async function updateBadge() {
  const data = await chrome.storage.local.get({ [STORAGE_KEY]: [] });
  const count = Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY].length : 0;
  try {
    await chrome.action.setBadgeText({ text: count ? String(count) : "" });
    await chrome.action.setBadgeBackgroundColor({ color: "#f97316" });
  } catch {
    // ignore
  }
}

async function handleInstantCollect(rawProduct, { openPopup = true } = {}) {
  if (openPopup) await tryOpenPopup();
  await setImportStatus({ active: true, text: "Importing...", ok: null });

  try {
    const result = await collectToLocalDb(rawProduct);
    await setImportStatus({
      active: false,
      done: true,
      ok: !!result.ok,
      text: result.ok
        ? result.message || "已采集到本地库"
        : result.error || "采集失败",
    });
    // 几秒后清掉状态，避免下次打开一直显示
    setTimeout(() => setImportStatus(null), 2500);
    return result;
  } catch (err) {
    await setImportStatus({
      active: false,
      done: true,
      ok: false,
      text: err?.message || String(err),
    });
    setTimeout(() => setImportStatus(null), 2500);
    throw err;
  }
}

async function handleBulkCollect(items) {
  await tryOpenPopup();
  const list = Array.isArray(items) ? items : [];
  let okCount = 0;
  let failCount = 0;

  for (let i = 0; i < list.length; i++) {
    await setImportStatus({
      active: true,
      text: `正在采集图文 ${i + 1}/${list.length}`,
      ok: null,
    });
    try {
      const result = await collectToLocalDb(list[i]);
      if (result?.ok) okCount += 1;
      else failCount += 1;
    } catch {
      failCount += 1;
    }
  }

  await chrome.storage.local.set({ [STORAGE_KEY]: [] });
  await updateBadge();
  await setImportStatus({
    active: false,
    done: true,
    ok: failCount === 0,
    text: `批量完成：成功 ${okCount}，失败 ${failCount}`,
  });
  setTimeout(() => setImportStatus(null), 3000);

  return { ok: true, okCount, failCount };
}

async function extractFromActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return { ok: false, error: "没有活动标签页" };

  try {
    return await chrome.tabs.sendMessage(tab.id, { type: "EXTRACT_PRODUCT" });
  } catch {
    return {
      ok: false,
      error: "当前页未注入采集脚本，请打开 1688 / Alibaba / AliExpress 商品页",
    };
  }
}

async function collectToLocalDb(rawProduct) {
  const settings = await getSettings();
  if (!settings.apiBaseUrl) {
    return { ok: false, error: "请先在设置中填写本地库 API 地址" };
  }

  const endpoint = joinUrl(
    settings.apiBaseUrl,
    settings.syncPath || "/api/collect"
  );

  let product = rawProduct;
  try {
    product = await enrichProductForCollect(rawProduct);
  } catch {
    product = rawProduct;
  }

  const body = {
    source: "mallsync-chrome-extension",
    product,
  };

  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (settings.apiKey) {
    headers.Authorization = `Bearer ${settings.apiKey}`;
    headers["X-API-Key"] = settings.apiKey;
  }

  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  } catch (err) {
    return {
      ok: false,
      error: `无法连接本地库：${err?.message || err}`,
    };
  }

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    const errMsg =
      data?.message || data?.error || text || `HTTP ${response.status}`;
    await pushHistory({
      title: product?.title || rawProduct?.title,
      platform: product?.platform || rawProduct?.platform,
      sourceUrl: product?.sourceUrl || rawProduct?.sourceUrl,
      ok: false,
      error: errMsg,
    });
    return { ok: false, error: errMsg, status: response.status, data };
  }

  await pushHistory({
    title: product?.title || rawProduct?.title,
    platform: product?.platform || rawProduct?.platform,
    sourceUrl: product?.sourceUrl || rawProduct?.sourceUrl,
    productId: product?.productId || rawProduct?.productId,
    ok: true,
    remoteId: data?.id || null,
  });

  return {
    ok: true,
    message: data?.message || "已采集到本地库",
    data,
  };
}

async function checkCollected(rawProduct = {}) {
  const settings = await getSettings();
  if (!settings.apiBaseUrl) {
    return { ok: false, collected: false, error: "请先在设置中填写本地库 API 地址" };
  }

  const params = new URLSearchParams();
  if (rawProduct.platform) params.set("platform", rawProduct.platform);
  const productId = rawProduct.productId || rawProduct.source_product_id || "";
  const sourceUrl = rawProduct.sourceUrl || rawProduct.source_url || "";
  if (productId) params.set("source_product_id", productId);
  if (sourceUrl) params.set("source_url", sourceUrl);

  const endpoint = `${joinUrl(settings.apiBaseUrl, "/api/products/lookup")}?${params.toString()}`;
  const headers = { Accept: "application/json" };
  if (settings.apiKey) {
    headers.Authorization = `Bearer ${settings.apiKey}`;
    headers["X-API-Key"] = settings.apiKey;
  }

  const response = await fetch(endpoint, { method: "GET", headers });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    return {
      ok: false,
      collected: false,
      error: data?.error || text || `HTTP ${response.status}`,
    };
  }
  return {
    ok: true,
    collected: Boolean(data?.collected),
    id: data?.id || null,
  };
}

async function testApi() {
  const settings = await getSettings();
  if (!settings.apiBaseUrl) {
    return { ok: false, error: "API 地址为空" };
  }

  const endpoint = joinUrl(settings.apiBaseUrl, "/api/health");
  const headers = { Accept: "application/json" };
  if (settings.apiKey) {
    headers.Authorization = `Bearer ${settings.apiKey}`;
    headers["X-API-Key"] = settings.apiKey;
  }

  try {
    const response = await fetch(endpoint, { method: "GET", headers });
    const text = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      body: text.slice(0, 500),
      error: response.ok ? undefined : `健康检查失败 HTTP ${response.status}`,
    };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

function joinUrl(base, path) {
  const normalizedBase = String(base || "").replace(/\/+$/, "");
  const normalizedPath = String(path || "").startsWith("/")
    ? path
    : `/${path || ""}`;
  return `${normalizedBase}${normalizedPath}`;
}

updateBadge();

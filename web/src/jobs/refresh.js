import {
  addLog,
  db,
  getProduct,
  getSettings,
  nowIso,
  productsDueForRefresh,
} from "../db.js";
import { calcSellPrice, effectiveStock, resolvePricingBase } from "../pricing.js";
import { pushProductPriceToMall, pushProductToMall } from "../mall-sync.js";
import { fetchAlibabaOfferPrices } from "../collect.js";

/**
 * 服务端尽力抓取公开页面中的价格/库存线索。
 * 站点反爬较强时可能失败，可改由扩展回写 /api/products/:id/refresh-data
 */
export async function fetchSourceSnapshot(sourceUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(sourceUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
    });
    const html = await response.text();
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    return { ok: true, ...parseSnapshotFromHtml(html, sourceUrl) };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  } finally {
    clearTimeout(timer);
  }
}

function parseSnapshotFromHtml(html, sourceUrl) {
  const result = {
    price: null,
    currency: null,
    stock: null,
    title: null,
    available: true,
  };

  const metaPrice =
    html.match(/property=["']og:price:amount["'][^>]*content=["']([^"']+)/i) ||
    html.match(/content=["']([^"']+)["'][^>]*property=["']og:price:amount["']/i);
  if (metaPrice) result.price = Number.parseFloat(metaPrice[1]);

  const metaCurrency =
    html.match(/property=["']og:price:currency["'][^>]*content=["']([^"']+)/i) ||
    html.match(/content=["']([^"']+)["'][^>]*property=["']og:price:currency["']/i);
  if (metaCurrency) result.currency = metaCurrency[1];

  const metaTitle =
    html.match(/property=["']og:title["'][^>]*content=["']([^"']+)/i) ||
    html.match(/content=["']([^"']+)["'][^>]*property=["']og:title["']/i);
  if (metaTitle) result.title = decodeHtml(metaTitle[1]);

  // JSON-LD
  const ldMatches = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const m of ldMatches) {
    try {
      const data = JSON.parse(m[1]);
      const items = Array.isArray(data) ? data : [data];
      for (const item of items) {
        const nodes = item?.["@graph"] ? item["@graph"] : [item];
        for (const node of nodes) {
          if (!node || !String(node["@type"] || "").includes("Product")) continue;
          if (node.name && !result.title) result.title = node.name;
          const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          if (offers?.price != null && result.price == null) {
            result.price = Number.parseFloat(offers.price);
          }
          if (offers?.priceCurrency) result.currency = offers.priceCurrency;
          if (offers?.availability) {
            result.available = !/OutOfStock|SoldOut/i.test(offers.availability);
            if (!result.available) result.stock = 0;
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // 常见库存/售罄文案
  if (/out of stock|sold out|补货中|已售罄|下架/i.test(html)) {
    result.available = false;
    if (result.stock == null) result.stock = 0;
  }

  // 1688 / AE 嵌入字段粗提取
  const pricePatterns = [
    /"price"\s*:\s*"?(?<p>\d+(?:\.\d+)?)"?/i,
    /"acturalPrice"\s*:\s*"?(?<p>\d+(?:\.\d+)?)"?/i,
    /"salePrice"\s*:\s*"?(?<p>\d+(?:\.\d+)?)"?/i,
    /"minPrice"\s*:\s*"?(?<p>\d+(?:\.\d+)?)"?/i,
  ];
  if (result.price == null) {
    for (const re of pricePatterns) {
      const m = html.match(re);
      if (m?.groups?.p) {
        result.price = Number.parseFloat(m.groups.p);
        break;
      }
    }
  }

  const stockPatterns = [
    /"skuStock"\s*:\s*(?<s>\d+)/i,
    /"canBookCount"\s*:\s*(?<s>\d+)/i,
    /"inventory"\s*:\s*(?<s>\d+)/i,
    /"stock"\s*:\s*(?<s>\d+)/i,
  ];
  if (result.stock == null) {
    for (const re of stockPatterns) {
      const m = html.match(re);
      if (m?.groups?.s) {
        result.stock = Number.parseInt(m.groups.s, 10);
        break;
      }
    }
  }

  if (/1688\.com/i.test(sourceUrl) && !result.currency) result.currency = "CNY";
  return result;
}

function decodeHtml(str) {
  return String(str)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function applyRefreshData(id, snapshot, { source = "manual" } = {}) {
  const product = getProduct(id);
  if (!product) {
    const err = new Error("product not found");
    err.status = 404;
    throw err;
  }

  const settings = getSettings();
  const ts = nowIso();
  let sourcePrice = product.source_price;
  let minPrice = product.details?.minPrice ?? null;
  let stock = product.stock;
  let priceChanged = product.price_changed;
  let stockChanged = product.stock_changed;
  let status = product.status;

  if (snapshot.price != null && Number.isFinite(Number(snapshot.price))) {
    const nextPrice = Number(snapshot.price);
    if (product.source_price == null || Number(product.source_price) !== nextPrice) {
      priceChanged = 1;
    }
    sourcePrice = nextPrice;
  }

  if (snapshot.minPrice != null && Number.isFinite(Number(snapshot.minPrice))) {
    const nextMin = Number(snapshot.minPrice);
    if (minPrice == null || Number(minPrice) !== nextMin) priceChanged = 1;
    minPrice = nextMin;
  }

  if (snapshot.stock != null && Number.isFinite(Number(snapshot.stock))) {
    const nextStock = effectiveStock(Number(snapshot.stock), settings);
    if (Number(product.stock) !== nextStock) stockChanged = 1;
    stock = nextStock;
  } else if (snapshot.available === false) {
    if (Number(product.stock) !== 0) stockChanged = 1;
    stock = 0;
  }

  if (stock <= 0) {
    if (settings.outOfStockAction === "pause") status = "paused";
    if (settings.outOfStockAction === "draft") status = "draft";
  }

  const details = { ...(product.details || {}), minPrice };
  const sellPrice = calcSellPrice(
    resolvePricingBase({ source_price: sourcePrice, details }, settings),
    settings
  );

  db.prepare(
    `UPDATE products SET
      title = COALESCE(?, title),
      currency = COALESCE(?, currency),
      source_price = ?,
      sell_price = ?,
      stock = ?,
      status = ?,
      details_json = ?,
      last_price_sync_at = ?,
      last_stock_sync_at = ?,
      price_changed = ?,
      stock_changed = ?,
      updated_at = ?
     WHERE id = ?`
  ).run(
    snapshot.title || null,
    snapshot.currency || null,
    sourcePrice,
    sellPrice,
    stock,
    status,
    JSON.stringify(details),
    ts,
    ts,
    priceChanged,
    stockChanged,
    ts,
    id
  );

  addLog({
    productId: id,
    type: stockChanged ? "stock" : "price",
    ok: true,
    message: `刷新成功(${source})`,
    detail: { snapshot, sourcePrice, sellPrice, stock },
  });

  const updated = getProduct(id);

  return { product: updated, priceChanged: !!priceChanged, stockChanged: !!stockChanged };
}

export async function refreshProductById(id) {
  const product = getProduct(id);
  if (!product) {
    const err = new Error("product not found");
    err.status = 404;
    throw err;
  }

  const snapshot = await fetchSourceSnapshot(product.source_url);
  if (String(product.platform || "").toLowerCase() === "alibaba" && product.source_product_id) {
    const offerPrices = await fetchAlibabaOfferPrices(product.source_product_id);
    if (offerPrices?.unitPrice != null && Number.isFinite(Number(offerPrices.unitPrice))) {
      snapshot.price = Number(offerPrices.unitPrice);
      snapshot.ok = true;
    }
    if (offerPrices?.minPrice != null && Number.isFinite(Number(offerPrices.minPrice))) {
      snapshot.minPrice = Number(offerPrices.minPrice);
      snapshot.ok = true;
    }
    if (snapshot.currency === "CNY") snapshot.currency = product.currency || "USD";
  }
  if (!snapshot.ok) {
    addLog({
      productId: id,
      type: "price",
      ok: false,
      message: `抓取失败: ${snapshot.error}`,
    });
    // 即使抓取失败也更新尝试时间，避免死循环打爆
    const ts = nowIso();
    db.prepare(
      `UPDATE products SET last_price_sync_at=?, last_stock_sync_at=?, updated_at=? WHERE id=?`
    ).run(ts, ts, ts, id);
    return { ok: false, error: snapshot.error, product };
  }

  const applied = applyRefreshData(id, snapshot, { source: "server-fetch" });
  const settings = getSettings();
  let mallPrice = null;

  if (applied.product?.mall_product_id) {
    mallPrice = await pushProductPriceToMall(id);
  }

  if (
    settings.autoPushMallOnChange &&
    (applied.priceChanged || applied.stockChanged) &&
    applied.product.mall_product_id
  ) {
    await pushProductToMall(id);
  }

  return { ok: true, ...applied, product: getProduct(id), mallPrice };
}

export async function runDueRefresh({ kind = "both", limit = 20 } = {}) {
  const ids = new Set();
  if (kind === "price" || kind === "both") {
    productsDueForRefresh("price", limit).forEach((p) => ids.add(p.id));
  }
  if (kind === "stock" || kind === "both") {
    productsDueForRefresh("stock", limit).forEach((p) => ids.add(p.id));
  }

  const results = [];
  for (const id of ids) {
    results.push({ id, ...(await refreshProductById(id)) });
  }

  addLog({
    type: "price",
    ok: true,
    message: `定期刷新完成 ${results.length} 条`,
    detail: {
      okCount: results.filter((r) => r.ok).length,
      failCount: results.filter((r) => !r.ok).length,
    },
  });

  return { count: results.length, results };
}

let timer = null;

export function startRefreshScheduler() {
  if (timer) clearInterval(timer);
  // 每 10 分钟检查一次到期任务
  timer = setInterval(async () => {
    const settings = getSettings();
    if (!settings.autoRefreshEnabled) return;
    try {
      await runDueRefresh({ kind: "both", limit: 15 });
    } catch (err) {
      console.error("[refresh-scheduler]", err);
    }
  }, 10 * 60 * 1000);

  console.log("[MallSync] price/stock refresh scheduler started");
}

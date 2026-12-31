import { addLog, db, getProduct, getSettings, nowIso } from "./db.js";
import { mediaPublicPayload } from "./media.js";

function joinUrl(base, path) {
  const b = String(base || "").replace(/\/+$/, "");
  const p = String(path || "").startsWith("/") ? path : `/${path || ""}`;
  return `${b}${p}`;
}

async function mallFetch(url, { method = "POST", body, apiKey }) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
    headers["X-API-Key"] = apiKey;
  }

  const response = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { response, data, text };
}

function cleanMallTitle(title) {
  return String(title || "")
    .replace(/\s*-\s*Buy Product on Alibaba\.com\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function mallDescriptionHtml(product) {
  const media = product.details?.media || {};
  let html = String(product.description || media.descriptionLocal || media.remoteDescription || "");
  const locals = media.descLocal || [];
  const remotes = media.descRemoteImages || [];
  locals.forEach((local, index) => {
    const remote = remotes[index];
    if (local && remote) html = html.split(local).join(remote);
  });
  html = html.replace(/<img\b[^>]*\bsrc\s*=\s*(["'])\/media\/[^"']*\1[^>]*>/gi, "");
  return html;
}

function mallGalleryImages(product) {
  const remotes = product.details?.media?.remoteImages || [];
  if (remotes.length) return remotes.filter((url) => /^https?:\/\//i.test(url));
  return (product.images || []).filter((url) => /^https?:\/\//i.test(url));
}

export function toMallPayload(rawProduct) {
  const product = mediaPublicPayload(rawProduct);
  const description = mallDescriptionHtml(product);
  return {
    source: "mallsync-local-db",
    status: product.status === "synced" ? "active" : product.status,
    product: {
      localId: product.id,
      platform: product.platform,
      productId: product.source_product_id,
      title: cleanMallTitle(product.title),
      description,
      descriptionHtml: description,
      price: product.sell_price,
      sourcePrice: product.source_price,
      currency: product.currency,
      shippingFee: product.shipping_fee,
      stock: product.stock,
      images: mallGalleryImages(product),
      sourceUrl: product.source_url,
      skus: (product.skus || []).map((s) => ({
        sku: s.sku_code,
        name: s.name,
        price: s.sell_price,
        sourcePrice: s.source_price,
        stock: s.stock,
        image: s.image || "",
      })),
      store: product.details?.store || null,
      orders: product.details?.orders || "",
      rating: product.details?.rating ?? null,
      specs: product.details?.specs || [],
      moq: product.details?.moq ?? null,
      mallProductId: product.mall_product_id || null,
    },
  };
}

export async function pushProductToMall(id) {
  const settings = getSettings();
  if (!settings.mallApiBaseUrl) {
    const err = new Error("未配置商城 API 地址");
    err.status = 400;
    throw err;
  }

  const product = getProduct(id);
  if (!product) {
    const err = new Error("product not found");
    err.status = 404;
    throw err;
  }

  const isUpdate = Boolean(product.mall_product_id);
  const path = isUpdate
    ? settings.mallUpdatePath || settings.mallSyncPath
    : settings.mallSyncPath || "/api/products/import";
  const endpoint = joinUrl(settings.mallApiBaseUrl, path);
  const payload = toMallPayload(product);

  try {
    const { response, data, text } = await mallFetch(endpoint, {
      method: "POST",
      body: payload,
      apiKey: settings.mallApiKey,
    });

    if (!response.ok) {
      const message = data?.message || data?.error || text || `HTTP ${response.status}`;
      addLog({
        productId: id,
        type: "mall",
        ok: false,
        message,
        detail: { status: response.status, data },
      });
      db.prepare(`UPDATE products SET status='error', updated_at=? WHERE id=?`).run(
        nowIso(),
        id
      );
      return { ok: false, error: message, data };
    }

    const rawMallId =
      data?.id || data?.productId || data?.mallProductId || product.mall_product_id || null;
    const mallNumber = Number(rawMallId);
    const mallId = Number.isFinite(mallNumber) && mallNumber > 0
      ? String(Math.trunc(mallNumber))
      : rawMallId
        ? String(rawMallId)
        : null;
    const ts = nowIso();
    db.prepare(
      `UPDATE products SET
        mall_product_id = COALESCE(?, mall_product_id),
        status = 'synced',
        last_mall_sync_at = ?,
        price_changed = 0,
        stock_changed = 0,
        updated_at = ?
      WHERE id = ?`
    ).run(mallId, ts, ts, id);

    addLog({
      productId: id,
      type: "mall",
      ok: true,
      message: isUpdate ? "已更新到商城" : "已推送到商城",
      detail: { mallId, data },
    });

    return { ok: true, product: getProduct(id), data };
  } catch (err) {
    addLog({
      productId: id,
      type: "mall",
      ok: false,
      message: err.message || String(err),
    });
    return { ok: false, error: err.message || String(err) };
  }
}

export async function pushChangedToMall(limit = 50) {
  const rows = db
    .prepare(
      `SELECT id FROM products
       WHERE status != 'paused'
         AND (price_changed = 1 OR stock_changed = 1 OR status = 'ready' OR mall_product_id IS NULL)
       ORDER BY updated_at DESC
       LIMIT ?`
    )
    .all(limit);

  const results = [];
  for (const row of rows) {
    results.push({ id: row.id, ...(await pushProductToMall(row.id)) });
  }
  return { count: results.length, results };
}

export async function testMallConnection() {
  const settings = getSettings();
  if (!settings.mallApiBaseUrl) {
    return { ok: false, error: "未配置商城 API" };
  }
  try {
    const endpoint = joinUrl(settings.mallApiBaseUrl, "/api/health");
    const { response, text } = await mallFetch(endpoint, {
      method: "GET",
      apiKey: settings.mallApiKey,
    });
    return {
      ok: response.ok,
      status: response.status,
      body: text.slice(0, 300),
      error: response.ok ? undefined : `HTTP ${response.status}`,
    };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
}

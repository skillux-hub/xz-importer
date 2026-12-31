import { addLog, db, getProduct, nowIso } from "./db.js";
import { getMallRecord } from "./malls.js";
import { mediaPublicPayload } from "./media.js";
import { getSupplier } from "./suppliers.js";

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
      mallId: product.mall_id || null,
    },
  };
}

function fail(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  throw err;
}

export function resolveProductMall(product, mallId) {
  if (mallId) {
    const mall = getMallRecord(mallId);
    if (!mall) fail("指定的同步商城不存在");
    if (!mall.enabled) fail(`商城「${mall.name}」已停用`);
    if (!mall.api_base_url) fail(`商城「${mall.name}」未配置 API 地址`);
    const supplier = product?.supplier_id ? getSupplier(product.supplier_id) : null;
    return { supplier, mall };
  }
  if (!product?.supplier_id) fail("商品未关联供应商，无法确定同步商城");
  const supplier = getSupplier(product.supplier_id);
  if (!supplier) fail("商品关联的供应商不存在");
  if (!supplier.mall_id) fail(`供应商「${supplier.name}」还没有指定商城`);
  const mall = getMallRecord(supplier.mall_id);
  if (!mall) fail(`供应商「${supplier.name}」绑定的商城不存在`);
  if (!mall.enabled) fail(`商城「${mall.name}」已停用`);
  if (!mall.api_base_url) fail(`商城「${mall.name}」未配置 API 地址`);
  return { supplier, mall };
}

export async function pushProductToMall(id, { mallId } = {}) {
  const product = getProduct(id);
  if (!product) {
    const err = new Error("product not found");
    err.status = 404;
    throw err;
  }

  const { mall } = resolveProductMall(product, mallId);
  const sameMall = !product.mall_id || Number(product.mall_id) === Number(mall.id);
  const isUpdate = Boolean(product.mall_product_id) && sameMall;
  const path = isUpdate
    ? mall.update_path || mall.sync_path
    : mall.sync_path || "/api/products/import";
  const endpoint = joinUrl(mall.api_base_url, path);
  const payload = toMallPayload({
    ...product,
    mall_product_id: isUpdate ? product.mall_product_id : null,
  });

  try {
    const { response, data, text } = await mallFetch(endpoint, {
      method: "POST",
      body: payload,
      apiKey: mall.api_key,
    });

    if (!response.ok) {
      const message = data?.message || data?.error || text || `HTTP ${response.status}`;
      addLog({
        productId: id,
        type: "mall",
        ok: false,
        message: `${mall.name}: ${message}`,
        detail: { mallId: mall.id, status: response.status, data },
      });
      db.prepare(`UPDATE products SET status='error', updated_at=? WHERE id=?`).run(
        nowIso(),
        id
      );
      return { ok: false, error: message, data };
    }

    const rawMallId =
      data?.id ||
      data?.productId ||
      data?.mallProductId ||
      (isUpdate ? product.mall_product_id : null) ||
      null;
    const mallNumber = Number(rawMallId);
    const mallProductId = Number.isFinite(mallNumber) && mallNumber > 0
      ? String(Math.trunc(mallNumber))
      : rawMallId
        ? String(rawMallId)
        : isUpdate
          ? product.mall_product_id
          : null;
    const ts = nowIso();
    db.prepare(
      `UPDATE products SET
        mall_product_id = ?,
        mall_id = ?,
        status = 'synced',
        last_mall_sync_at = ?,
        price_changed = 0,
        stock_changed = 0,
        updated_at = ?
      WHERE id = ?`
    ).run(mallProductId, mall.id, ts, ts, id);

    addLog({
      productId: id,
      type: "mall",
      ok: true,
      message: isUpdate ? `已更新到 ${mall.name}` : `已推送到 ${mall.name}`,
      detail: { mallId: mall.id, mallProductId, data },
    });

    return { ok: true, product: getProduct(id), data };
  } catch (err) {
    addLog({
      productId: id,
      type: "mall",
      ok: false,
      message: `${mall.name}: ${err.message || String(err)}`,
      detail: { mallId: mall.id },
    });
    return { ok: false, error: err.message || String(err) };
  }
}

export async function pushProductPriceToMall(id, { mallId } = {}) {
  const product = getProduct(id);
  if (!product) {
    const err = new Error("product not found");
    err.status = 404;
    throw err;
  }
  if (!product.mall_product_id) return { ok: true, skipped: true };
  if (product.sell_price == null || !Number.isFinite(Number(product.sell_price))) {
    return { ok: false, error: "售价为空，无法同步到商城" };
  }

  const { mall } = resolveProductMall(product, mallId || product.mall_id);
  const endpoint = joinUrl(mall.api_base_url, mall.update_path || "/api/products/update");
  const payload = {
    priceOnly: true,
    product: {
      mallProductId: product.mall_product_id,
      price: Number(product.sell_price),
      sourcePrice: product.source_price,
    },
  };

  try {
    const { response, data, text } = await mallFetch(endpoint, {
      method: "POST",
      body: payload,
      apiKey: mall.api_key,
    });
    if (!response.ok) {
      const message = data?.message || data?.error || text || `HTTP ${response.status}`;
      addLog({
        productId: id,
        type: "mall",
        ok: false,
        message: `${mall.name}: 售价同步失败 ${message}`,
        detail: { mallId: mall.id, status: response.status, priceOnly: true },
      });
      return { ok: false, error: message, data };
    }

    const ts = nowIso();
    db.prepare(
      `UPDATE products SET last_mall_sync_at=?, price_changed=0, updated_at=? WHERE id=?`
    ).run(ts, ts, id);
    addLog({
      productId: id,
      type: "mall",
      ok: true,
      message: `已同步售价到 ${mall.name}`,
      detail: { mallId: mall.id, mallProductId: product.mall_product_id, sellPrice: product.sell_price, priceOnly: true },
    });
    return { ok: true, product: getProduct(id), data };
  } catch (err) {
    addLog({
      productId: id,
      type: "mall",
      ok: false,
      message: `${mall.name}: 售价同步失败 ${err.message || String(err)}`,
      detail: { mallId: mall.id, priceOnly: true },
    });
    return { ok: false, error: err.message || String(err) };
  }
}

export async function pushChangedToMall(limit = 50) {
  const rows = db
    .prepare(
      `SELECT p.id FROM products p
       JOIN suppliers s ON s.id = p.supplier_id
       JOIN malls m ON m.id = s.mall_id AND m.enabled = 1
       WHERE p.status != 'paused'
         AND (
           p.price_changed = 1
           OR p.stock_changed = 1
           OR p.status = 'ready'
           OR p.mall_product_id IS NULL
           OR p.mall_id IS NULL
           OR p.mall_id != s.mall_id
         )
       ORDER BY p.updated_at DESC
       LIMIT ?`
    )
    .all(limit);

  const results = [];
  for (const row of rows) {
    results.push({ id: row.id, ...(await pushProductToMall(row.id)) });
  }
  return { count: results.length, results };
}

export async function pushProductsToMall(ids, { mallId } = {}) {
  const uniqueIds = [...new Set((ids || []).map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
  if (!uniqueIds.length) fail("请选择要推送的商品");
  if (uniqueIds.length > 100) fail("一次最多推送 100 个商品");

  const results = [];
  for (const id of uniqueIds) {
    try {
      results.push({ id, ...(await pushProductToMall(id, { mallId })) });
    } catch (err) {
      results.push({ id, ok: false, error: err.message || String(err) });
    }
  }
  const okCount = results.filter((item) => item.ok).length;
  return {
    count: results.length,
    okCount,
    failCount: results.length - okCount,
    results,
  };
}

export async function pushSupplierToMall(supplierId, { limit = 0 } = {}) {
  const supplier = getSupplier(supplierId);
  if (!supplier) fail("供应商不存在", 404);
  if (!supplier.mall_id) fail(`供应商「${supplier.name}」还没有指定商城`);
  const mall = getMallRecord(supplier.mall_id);
  if (!mall) fail(`供应商「${supplier.name}」绑定的商城不存在`);
  if (!mall.enabled) fail(`商城「${mall.name}」已停用`);

  const size = Math.max(0, Number(limit) || 0);
  const rows = size
    ? db
        .prepare(
          `SELECT id FROM products
           WHERE supplier_id = ? AND status != 'paused'
           ORDER BY updated_at DESC
           LIMIT ?`
        )
        .all(supplier.id, size)
    : db
        .prepare(
          `SELECT id FROM products
           WHERE supplier_id = ? AND status != 'paused'
           ORDER BY updated_at DESC`
        )
        .all(supplier.id);

  const results = [];
  for (const row of rows) {
    results.push({ id: row.id, ...(await pushProductToMall(row.id)) });
  }
  const okCount = results.filter((item) => item.ok).length;
  return {
    supplierId: supplier.id,
    mallId: mall.id,
    mallName: mall.name,
    count: results.length,
    okCount,
    failCount: results.length - okCount,
    results,
  };
}

export async function testMallConnection(mallId) {
  const mall = mallId ? getMallRecord(mallId) : db.prepare(`SELECT * FROM malls WHERE enabled = 1 ORDER BY id ASC LIMIT 1`).get();
  if (!mall?.api_base_url) {
    return { ok: false, error: "未配置商城 API" };
  }
  try {
    const endpoint = joinUrl(mall.api_base_url, "/api/health");
    const { response, text } = await mallFetch(endpoint, {
      method: "GET",
      apiKey: mall.api_key,
    });
    return {
      ok: response.ok,
      status: response.status,
      mallId: mall.id,
      mallName: mall.name,
      body: text.slice(0, 300),
      error: response.ok ? undefined : `HTTP ${response.status}`,
    };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
}

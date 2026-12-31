import {
  addLog,
  db,
  findBySource,
  getProduct,
  getSettings,
  listAllProducts,
  nowIso,
} from "./db.js";
import { calcSellPrice, effectiveShipping, effectiveStock, resolvePricingBase } from "./pricing.js";
import { ensureSupplierForProduct, getSupplier, touchSupplier } from "./suppliers.js";
import { relocateProductMedia, removeProductMedia, syncProductMedia } from "./media.js";
import {
  offerMinPriceFromJson,
  offerMoqFromJson,
  offerUnitPriceFromJson,
  parseMoqText,
  parseMoqValue,
  stripSkippedDescriptionModules,
} from "./alibaba-detail.js";

async function fetchAlibabaOfferPayload(productId) {
  if (!productId) return null;
  try {
    const response = await fetch(
      `https://open-s.alibaba.com/openservice/productOfferResultViewService?productId=${encodeURIComponent(
        productId
      )}`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
          Accept: "application/json,*/*",
          Referer: "https://www.alibaba.com/",
        },
      }
    );
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

export async function fetchAlibabaOfferMoq(productId) {
  const data = await fetchAlibabaOfferPayload(productId);
  return data ? offerMoqFromJson(data, productId) : null;
}

export async function fetchAlibabaOfferUnitPrice(productId) {
  const data = await fetchAlibabaOfferPayload(productId);
  return data ? offerUnitPriceFromJson(data, productId) : null;
}

export async function fetchAlibabaOfferPrices(productId) {
  const data = await fetchAlibabaOfferPayload(productId);
  if (!data) return null;
  return {
    unitPrice: offerUnitPriceFromJson(data, productId),
    minPrice: offerMinPriceFromJson(data, productId),
  };
}

async function resolveCollectMoq(raw, existing, platform, sourceProductId) {
  let moq = parseMoqValue(raw.moq ?? existing?.details?.moq);
  let moqText = parseMoqText(raw.moqText || raw.moq || existing?.details?.moqText || existing?.details?.moq);
  if (moq == null && String(platform).toLowerCase() === "alibaba" && sourceProductId) {
    const offerMoq = await fetchAlibabaOfferMoq(sourceProductId);
    if (offerMoq) {
      moq = offerMoq.moq;
      moqText = offerMoq.moqText || moqText;
    }
  }
  return { moq, moqText };
}

function resolveCollectCurrency(raw, existing, platform) {
  const id = String(platform || "").toLowerCase();
  if (id === "1688") return "CNY";
  if (id === "alibaba") return "USD";
  return raw?.currency || existing?.currency || "USD";
}

async function resolveCollectPrices(raw, existing, platform, sourceProductId) {
  const fallbackUnit =
    raw.price != null
      ? Number(raw.price)
      : raw.source_price != null
        ? Number(raw.source_price)
        : null;
  const fallbackMin =
    raw.minPrice != null
      ? Number(raw.minPrice)
      : raw.priceMax != null && raw.price != null
        ? Math.min(Number(raw.price), Number(raw.priceMax))
        : existing?.details?.minPrice != null
          ? Number(existing.details.minPrice)
          : null;
  let unitPrice = Number.isFinite(fallbackUnit) ? fallbackUnit : null;
  let minPrice = Number.isFinite(fallbackMin) ? fallbackMin : null;
  if (String(platform).toLowerCase() === "alibaba" && sourceProductId) {
    const offerPrices = await fetchAlibabaOfferPrices(sourceProductId);
    if (offerPrices?.unitPrice != null && Number.isFinite(Number(offerPrices.unitPrice))) {
      unitPrice = Number(offerPrices.unitPrice);
    }
    if (offerPrices?.minPrice != null && Number.isFinite(Number(offerPrices.minPrice))) {
      minPrice = Number(offerPrices.minPrice);
    }
  }
  if (minPrice == null && unitPrice != null) minPrice = unitPrice;
  return { unitPrice, minPrice };
}

export async function backfillMissingMoq() {
  const rows = listAllProducts().filter(
    (item) =>
      String(item.platform || "").toLowerCase() === "alibaba" &&
      item.source_product_id &&
      (item.details?.moq == null || item.details?.moq === "")
  );
  let updated = 0;
  for (const item of rows) {
    const offerMoq = await fetchAlibabaOfferMoq(item.source_product_id);
    if (!offerMoq || offerMoq.moq == null) continue;
    const details = { ...(item.details || {}), moq: offerMoq.moq, moqText: offerMoq.moqText || "" };
    db.prepare(`UPDATE products SET details_json = ?, updated_at = ? WHERE id = ?`).run(
      JSON.stringify(details),
      nowIso(),
      item.id
    );
    updated += 1;
  }
  return { updated, total: rows.length };
}

export async function backfillUnitPrices() {
  const settings = getSettings();
  const rows = listAllProducts().filter(
    (item) => String(item.platform || "").toLowerCase() === "alibaba" && item.source_product_id
  );
  let updated = 0;
  for (const item of rows) {
    const offerPrices = await fetchAlibabaOfferPrices(item.source_product_id);
    const unitPrice = offerPrices?.unitPrice;
    const minPrice = offerPrices?.minPrice;
    if (unitPrice == null || !Number.isFinite(Number(unitPrice))) continue;
    const nextMin = minPrice != null && Number.isFinite(Number(minPrice)) ? Number(minPrice) : unitPrice;
    const details = { ...(item.details || {}), minPrice: nextMin };
    const sameUnit = Number(item.source_price) === Number(unitPrice);
    const sameMin = Number(item.details?.minPrice) === Number(nextMin);
    if (sameUnit && sameMin) continue;
    const sellPrice = calcSellPrice(
      resolvePricingBase({ source_price: unitPrice, details }, settings),
      settings
    );
    db.prepare(
      `UPDATE products SET source_price=?, sell_price=?, details_json=?, price_changed=1, updated_at=? WHERE id=?`
    ).run(unitPrice, sellPrice, JSON.stringify(details), nowIso(), item.id);
    updated += 1;
  }
  return { updated, total: rows.length };
}

export async function collectProduct(payload) {
  const settings = getSettings();
  const raw = payload?.product || payload;
  if (!raw?.title) {
    const err = new Error("product.title is required");
    err.status = 400;
    throw err;
  }

  const platform = raw.platform || "unknown";
  const sourceProductId = String(raw.productId || raw.source_product_id || "");
  const sourceUrl = raw.sourceUrl || raw.source_url || "";
  if (!sourceUrl) {
    const err = new Error("product.sourceUrl is required");
    err.status = 400;
    throw err;
  }

  const existing = findBySource(platform, sourceProductId, sourceUrl);
  if (raw.description) raw.description = stripSkippedDescriptionModules(raw.description);
  const ts = nowIso();
  const images = Array.isArray(raw.images) ? raw.images : [];
  const priceInfo = await resolveCollectPrices(raw, existing, platform, sourceProductId);
  const sourcePrice = priceInfo.unitPrice;

  const hasStockInput =
    raw.stock != null || (raw.skus || []).some((s) => s.stock != null);
  const rawStock = hasStockInput
    ? raw.stock != null
      ? Number(raw.stock)
      : (raw.skus || []).reduce((sum, s) => sum + (Number(s.stock) || 0), 0)
    : null;

  const details = {
    store: raw.store || existing?.details?.store || null,
    orders: raw.orders || "",
    rating: raw.rating ?? null,
    specs:
      Array.isArray(raw.specs) && raw.specs.length
        ? raw.specs
        : existing?.details?.specs || [],
    shipping: raw.shipping || null,
    moq: null,
    moqText: "",
    detailsSource: raw.detailsSource || raw.source || "",
    video: raw.video || null,
    attributes: raw.attributes || null,
  };

  const moqInfo = await resolveCollectMoq(raw, existing, platform, sourceProductId);
  details.moq = moqInfo.moq;
  details.moqText = moqInfo.moqText;
  details.minPrice = priceInfo.minPrice;

  const supplier = await ensureSupplierForProduct(
    {
      ...raw,
      platform,
      sourceUrl,
      productId: sourceProductId,
      store: raw.store || existing?.details?.store || null,
    },
    platform
  );
  if (supplier) {
    details.store = {
      ...(details.store || {}),
      name: supplier.name,
      id: supplier.source_id || details.store?.id || "",
      subdomain: supplier.subdomain || details.store?.subdomain || "",
      url: supplier.shop_url || details.store?.url || "",
      supplierId: supplier.id,
    };
  }

  const sellPrice = calcSellPrice(
    resolvePricingBase({ source_price: sourcePrice, details }, settings),
    settings
  );
  const shippingFee =
    settings.shippingMode === "separate" ? effectiveShipping(settings) : 0;
  // 列表采集常无真实库存：未提供时保持原值，新建则记为 null（未知），由后续库存同步填充
  const finalStock =
    rawStock != null
      ? effectiveStock(rawStock, settings)
      : existing
        ? existing.stock
        : null;

  let id;
  let created = false;

  if (existing) {
    id = existing.id;
    const priceChanged =
      sourcePrice != null &&
      existing.source_price != null &&
      Number(sourcePrice) !== Number(existing.source_price)
        ? 1
        : existing.price_changed;
    const stockChanged =
      raw.stock != null && Number(raw.stock) !== Number(existing.stock)
        ? 1
        : existing.stock_changed;

    db.prepare(
      `UPDATE products SET
        title = ?, description = ?, images_json = ?, currency = ?,
        source_price = ?, sell_price = ?, shipping_fee = ?, stock = ?,
        source_url = ?, source_product_id = COALESCE(NULLIF(?, ''), source_product_id),
        supplier_id = COALESCE(?, supplier_id),
        details_json = ?,
        last_collected_at = ?,
        last_price_sync_at = CASE WHEN ? IS NOT NULL THEN ? ELSE last_price_sync_at END,
        last_stock_sync_at = CASE WHEN ? THEN ? ELSE last_stock_sync_at END,
        price_changed = ?, stock_changed = ?,
        status = CASE WHEN status = 'paused' THEN status ELSE ? END,
        updated_at = ?
      WHERE id = ?`
    ).run(
      raw.title,
      raw.description || existing.description || "",
      JSON.stringify(images.length ? images : existing.images || []),
      resolveCollectCurrency(raw, existing, platform),
      sourcePrice,
      sellPrice,
      shippingFee,
      finalStock,
      sourceUrl,
      sourceProductId,
      supplier?.id || null,
      JSON.stringify({ ...(existing.details || {}), ...details }),
      ts,
      sourcePrice,
      ts,
      hasStockInput ? 1 : 0,
      ts,
      priceChanged,
      stockChanged,
      settings.defaultCollectStatus || "ready",
      ts,
      id
    );
  } else {
    created = true;
    const inserted = db.prepare(
      `INSERT INTO products(
        platform, source_product_id, source_url, title, description, images_json,
        currency, source_price, sell_price, shipping_fee, stock, status,
        supplier_id, details_json,
        last_collected_at, last_price_sync_at, last_stock_sync_at,
        price_changed, stock_changed, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      platform,
      sourceProductId || null,
      sourceUrl,
      raw.title,
      raw.description || "",
      JSON.stringify(images),
      resolveCollectCurrency(raw, null, platform),
      sourcePrice,
      sellPrice,
      shippingFee,
      finalStock,
      settings.defaultCollectStatus || "ready",
      supplier?.id || null,
      JSON.stringify(details),
      ts,
      sourcePrice != null ? ts : null,
      hasStockInput ? ts : null,
      0,
      0,
      ts,
      ts
    );
    id = Number(inserted.lastInsertRowid);
  }

  replaceSkus(id, raw.skus || [], settings);

  const linkedSupplierId = supplier?.id || existing?.supplier_id || null;
  if (existing?.supplier_id && linkedSupplierId && existing.supplier_id !== linkedSupplierId) {
    touchSupplier(existing.supplier_id);
  }
  if (linkedSupplierId) touchSupplier(linkedSupplierId);
  relocateProductMedia(getProduct(id));
  const linkedSupplier = linkedSupplierId ? getSupplier(linkedSupplierId) : null;

  addLog({
    productId: id,
    type: "collect",
    ok: true,
    message: created ? "采集入库" : "更新入库",
    detail: {
      platform,
      sourceProductId,
      sourceUrl,
      sourcePrice,
      sellPrice,
      supplierId: linkedSupplierId,
      supplierName: linkedSupplier?.name || "",
      productCount: linkedSupplier?.product_count ?? null,
    },
  });

  try {
    const synced = await syncProductMedia(id, { force: true });
    return {
      created,
      product: synced || getProduct(id),
      supplier: linkedSupplierId ? getSupplier(linkedSupplierId) : null,
    };
  } catch (err) {
    addLog({
      productId: id,
      type: "collect",
      ok: false,
      message: `商品已入库，但图文下载失败：${err.message || err}`,
    });
    return {
      created,
      product: getProduct(id),
      supplier: linkedSupplierId ? getSupplier(linkedSupplierId) : null,
    };
  }
}

function replaceSkus(productId, skus, settings) {
  if (!Array.isArray(skus)) return;
  const ts = nowIso();
  db.prepare(`DELETE FROM skus WHERE product_id = ?`).run(productId);
  const insert = db.prepare(
    `INSERT INTO skus(product_id, sku_code, name, source_price, sell_price, stock, image, updated_at)
     VALUES(?,?,?,?,?,?,?,?)`
  );
  for (let i = 0; i < skus.length; i++) {
    const sku = skus[i];
    const sourcePrice = sku.price != null ? Number(sku.price) : null;
    insert.run(
      productId,
      String(sku.sku || sku.sku_code || `sku_${i + 1}`),
      sku.name || "",
      sourcePrice,
      calcSellPrice(sourcePrice, settings),
      sku.stock != null ? Number(sku.stock) : null,
      sku.image || "",
      ts
    );
  }
}

export function updateProductFields(id, patch = {}) {
  const product = getProduct(id);
  if (!product) {
    const err = new Error("product not found");
    err.status = 404;
    throw err;
  }

  const settings = getSettings();
  const ts = nowIso();
  const next = {
    title: patch.title ?? product.title,
    description: patch.description ?? product.description,
    notes: patch.notes ?? product.notes,
    status: patch.status ?? product.status,
    source_price:
      patch.source_price != null ? Number(patch.source_price) : product.source_price,
    stock: patch.stock != null ? Number(patch.stock) : product.stock,
    shipping_fee:
      patch.shipping_fee != null ? Number(patch.shipping_fee) : product.shipping_fee,
    source_product_id:
      patch.source_product_id != null || patch.productId != null
        ? String(patch.source_product_id || patch.productId)
        : product.source_product_id,
    source_url: patch.source_url || patch.sourceUrl || product.source_url,
  };

  let sellPrice =
    patch.sell_price != null
      ? Number(patch.sell_price)
      : calcSellPrice(resolvePricingBase({ ...product, source_price: next.source_price }, settings), settings);

  if (patch.recalcPrice) {
    sellPrice = calcSellPrice(
      resolvePricingBase({ ...product, source_price: next.source_price }, settings),
      settings
    );
    next.shipping_fee =
      settings.shippingMode === "separate" ? effectiveShipping(settings) : 0;
  }

  const priceChanged =
    Number(sellPrice) !== Number(product.sell_price) ||
    Number(next.source_price) !== Number(product.source_price)
      ? 1
      : product.price_changed;
  const stockChanged =
    Number(next.stock) !== Number(product.stock) ? 1 : product.stock_changed;

  db.prepare(
    `UPDATE products SET
      title=?, description=?, notes=?, status=?,
      source_price=?, sell_price=?, shipping_fee=?, stock=?,
      source_product_id=?, source_url=?,
      price_changed=?, stock_changed=?, updated_at=?
     WHERE id=?`
  ).run(
    next.title,
    next.description,
    next.notes,
    next.status,
    next.source_price,
    sellPrice,
    next.shipping_fee,
    next.stock,
    next.source_product_id,
    next.source_url,
    priceChanged,
    stockChanged,
    ts,
    id
  );

  return getProduct(id);
}

export function deleteProduct(id) {
  const product = getProduct(id);
  if (!product) {
    const err = new Error("product not found");
    err.status = 404;
    throw err;
  }
  db.prepare(`DELETE FROM skus WHERE product_id = ?`).run(id);
  db.prepare(`DELETE FROM products WHERE id = ?`).run(id);
  removeProductMedia(product);
  if (product.supplier_id) touchSupplier(product.supplier_id);
  addLog({
    productId: id,
    type: "delete",
    ok: true,
    message: `删除商品：${product.title || id}`,
    detail: { id, platform: product.platform, source_product_id: product.source_product_id },
  });
  return { id };
}

export function deleteProducts(ids = []) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
  if (!list.length) {
    const err = new Error("ids is required");
    err.status = 400;
    throw err;
  }
  let deleted = 0;
  const failed = [];
  for (const id of list) {
    try {
      deleteProduct(id);
      deleted += 1;
    } catch {
      failed.push(id);
    }
  }
  addLog({
    type: "batch_delete",
    ok: failed.length === 0,
    message: `批量删除商品：成功 ${deleted}，失败 ${failed.length}`,
    detail: { deleted, failed, requested: list.length },
  });
  return { deleted, failed, requested: list.length };
}

export function recalcAllPrices() {
  const settings = getSettings();
  const rows = listAllProducts();
  const ts = nowIso();
  const stmt = db.prepare(
    `UPDATE products SET sell_price=?, shipping_fee=?, price_changed=1, updated_at=? WHERE id=?`
  );
  for (const row of rows) {
    stmt.run(
      calcSellPrice(resolvePricingBase(row, settings), settings),
      settings.shippingMode === "separate" ? effectiveShipping(settings) : 0,
      ts,
      row.id
    );
  }
  addLog({
    type: "price",
    ok: true,
    message: `按规则重算全部售价（${rows.length}）`,
  });
  return { count: rows.length };
}

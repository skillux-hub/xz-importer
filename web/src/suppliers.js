import { addLog, db, nowIso, parseDetails, toId } from "./db.js";
import { offerStoreFromJson } from "./alibaba-detail.js";
import { assertDetailRules, parseDetailRules } from "./detail-rules.js";
import { defaultMallIdForNewSupplier, getMallRecord } from "./malls.js";

const ALLMATCH_PREVIOUS_PATTERNS = [
  "H9b7cd37d7e244e99b08997d45ae3d5f1r[\\s\\S]*",
  "<h3>\\s*(?:FAQ|FAQs|常见问题)\\s*</h3>[\\s\\S]*",
  "<h3>\\s*(?:About this supplier|Supplier|关于供应商|关于此供应商)\\s*</h3>[\\s\\S]*",
];

const ALLMATCH_EXAMPLE_RULES = {
  patterns: [
    "(?:<(?:p|div)[^>]*>\\s*)?<img\\b[^>]*H9b7cd37d7e244e99b08997d45ae3d5f1r[^>]*>[\\s\\S]*",
    "<h3>\\s*(?:FAQ|FAQs|常见问题)\\s*</h3>[\\s\\S]*",
    "<h3>\\s*(?:About this supplier|Supplier|关于供应商|关于此供应商)\\s*</h3>[\\s\\S]*",
  ],
};

function clean(value) {
  return String(value || "").trim();
}

function normalizePlatform(platform) {
  const value = clean(platform).toLowerCase();
  if (["alibaba", "aliexpress", "1688"].includes(value)) return value;
  return value || "alibaba";
}

function hydrateSupplier(row, productCount) {
  if (!row) return null;
  return {
    ...row,
    mall_id: row.mall_id || null,
    mall_name: row.mall_name || "",
    product_count: productCount ?? row.product_count ?? 0,
    detail_rules: parseDetailRules(row.detail_rules_json),
  };
}

function resolveMallId(value, { fallback = null } = {}) {
  if (value === undefined) return fallback;
  if (value === null || value === "") return null;
  const mallId = toId(value);
  if (!mallId || !getMallRecord(mallId)) {
    const err = new Error("指定的商城不存在");
    err.status = 400;
    throw err;
  }
  return mallId;
}

function incomingDetailRules(input = {}) {
  if (input.detail_rules != null) return assertDetailRules(input.detail_rules);
  if (input.detailRules != null) return assertDetailRules(input.detailRules);
  if (input.detail_rules_json != null) return assertDetailRules(input.detail_rules_json);
  return null;
}

export function getSupplier(id) {
  const supplierId = toId(id);
  if (!supplierId) return null;
  const row = db
    .prepare(
      `SELECT s.*, m.name AS mall_name
       FROM suppliers s
       LEFT JOIN malls m ON m.id = s.mall_id
       WHERE s.id = ?`
    )
    .get(supplierId);
  if (!row) return null;
  const productCount = db
    .prepare(`SELECT COUNT(*) AS c FROM products WHERE supplier_id = ?`)
    .get(supplierId).c;
  return hydrateSupplier(row, productCount);
}

function findSupplierMatch({ platform, sourceId, subdomain, shopUrl, name }) {
  if (platform && sourceId) {
    const row = db
      .prepare(`SELECT * FROM suppliers WHERE platform = ? AND source_id = ? AND source_id != ''`)
      .get(platform, sourceId);
    if (row) return row;
  }
  if (platform && subdomain) {
    const row = db
      .prepare(`SELECT * FROM suppliers WHERE platform = ? AND subdomain = ? AND subdomain != ''`)
      .get(platform, subdomain);
    if (row) return row;
  }
  if (platform && shopUrl) {
    const row = db
      .prepare(`SELECT * FROM suppliers WHERE platform = ? AND shop_url = ? AND shop_url != ''`)
      .get(platform, shopUrl);
    if (row) return row;
  }
  if (platform && name) {
    const row = db
      .prepare(`SELECT * FROM suppliers WHERE platform = ? AND name = ?`)
      .get(platform, name);
    if (row) return row;
  }
  return null;
}

export function upsertSupplier(input = {}, { log = false } = {}) {
  const name = clean(input.name);
  if (!name) {
    const err = new Error("供应商名称不能为空");
    err.status = 400;
    throw err;
  }

  const platform = normalizePlatform(input.platform);
  const shopUrl = clean(input.shop_url || input.shopUrl || input.url);
  const subdomain = clean(input.subdomain);
  const sourceId = clean(input.source_id || input.sourceId);
  const notes = clean(input.notes);
  const detailRules = incomingDetailRules(input);
  const detailRulesJson = detailRules ? JSON.stringify(detailRules) : null;
  const ts = nowIso();

  const existing = input.supplierId
    ? db.prepare(`SELECT * FROM suppliers WHERE id = ?`).get(toId(input.supplierId))
    : findSupplierMatch({ platform, sourceId, subdomain, shopUrl, name });

  if (existing) {
    db.prepare(
      `UPDATE suppliers SET
        name = ?, platform = ?, shop_url = ?, subdomain = ?, source_id = ?,
        notes = CASE WHEN ? != '' THEN ? ELSE notes END,
        detail_rules_json = CASE WHEN ? IS NOT NULL THEN ? ELSE detail_rules_json END,
        updated_at = ?
       WHERE id = ?`
    ).run(
      name || existing.name,
      platform || existing.platform,
      shopUrl || existing.shop_url,
      subdomain || existing.subdomain,
      sourceId || existing.source_id,
      notes,
      notes,
      detailRulesJson,
      detailRulesJson,
      ts,
      existing.id
    );
    return getSupplier(existing.id);
  }

  const mallId = resolveMallId(input.mall_id ?? input.mallId, {
    fallback: defaultMallIdForNewSupplier(),
  });
  const inserted = db.prepare(
    `INSERT INTO suppliers(name, platform, shop_url, subdomain, source_id, notes, detail_rules_json, mall_id, created_at, updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?)`
  ).run(name, platform, shopUrl, subdomain, sourceId, notes, detailRulesJson || "{}", mallId, ts, ts);
  const id = Number(inserted.lastInsertRowid);

  if (log) {
    addLog({
      type: "supplier",
      ok: true,
      message: `添加供应商：${name}`,
      detail: { id, platform, shopUrl, subdomain },
    });
  }
  return getSupplier(id);
}

export function createSupplier(input = {}) {
  const name = clean(input.name);
  const platform = normalizePlatform(input.platform);
  if (!name) {
    const err = new Error("供应商名称不能为空");
    err.status = 400;
    throw err;
  }
  const duplicate = findSupplierMatch({
    platform,
    sourceId: clean(input.source_id || input.sourceId),
    subdomain: clean(input.subdomain),
    shopUrl: clean(input.shop_url || input.shopUrl),
    name,
  });
  if (duplicate) {
    const err = new Error("供应商已存在");
    err.status = 409;
    throw err;
  }
  return upsertSupplier(input, { log: true });
}

export function updateSupplier(id, patch = {}) {
  const existing = getSupplier(id);
  if (!existing) {
    const err = new Error("供应商不存在");
    err.status = 404;
    throw err;
  }
  const next = upsertSupplier({
    supplierId: id,
    name: patch.name ?? existing.name,
    platform: patch.platform ?? existing.platform,
    shop_url: patch.shop_url ?? patch.shopUrl ?? existing.shop_url,
    subdomain: patch.subdomain ?? existing.subdomain,
    source_id: patch.source_id ?? patch.sourceId ?? existing.source_id,
    notes: patch.notes ?? existing.notes,
    detail_rules:
      patch.detail_rules ??
      patch.detailRules ??
      patch.detail_rules_json ??
      existing.detail_rules,
  });
  if (Object.prototype.hasOwnProperty.call(patch, "mall_id") || Object.prototype.hasOwnProperty.call(patch, "mallId")) {
    const mallId = resolveMallId(patch.mall_id ?? patch.mallId);
    db.prepare(`UPDATE suppliers SET mall_id = ?, updated_at = ? WHERE id = ?`).run(
      mallId,
      nowIso(),
      next.id
    );
  }
  const saved = getSupplier(next.id);
  addLog({
    type: "supplier",
    ok: true,
    message: `更新供应商：${saved.name}`,
    detail: { id, mallId: saved.mall_id },
  });
  return saved;
}

export function deleteSupplier(id) {
  const existing = getSupplier(id);
  if (!existing) {
    const err = new Error("供应商不存在");
    err.status = 404;
    throw err;
  }
  db.prepare(`UPDATE products SET supplier_id = NULL WHERE supplier_id = ?`).run(id);
  db.prepare(`DELETE FROM suppliers WHERE id = ?`).run(id);
  addLog({
    type: "supplier",
    ok: true,
    message: `删除供应商：${existing.name}`,
    detail: { id, productCount: existing.product_count },
  });
  return { id };
}

export function listSuppliers({
  q = "",
  platform = "",
  page = 1,
  pageSize = 20,
} = {}) {
  const where = [];
  const params = [];
  if (q) {
    where.push(`(s.name LIKE ? OR s.shop_url LIKE ? OR s.subdomain LIKE ? OR s.source_id LIKE ? OR s.notes LIKE ?)`);
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }
  if (platform) {
    where.push(`s.platform = ?`);
    params.push(platform);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = db.prepare(`SELECT COUNT(*) AS c FROM suppliers s ${whereSql}`).get(...params).c;
  const size = Math.min(100, Math.max(1, Number(pageSize) || 20));
  const current = Math.max(1, Number(page) || 1);
  const offset = (current - 1) * size;
  const items = db
    .prepare(
      `SELECT s.*,
        m.name AS mall_name,
        (SELECT COUNT(*) FROM products p WHERE p.supplier_id = s.id) AS product_count
       FROM suppliers s
       LEFT JOIN malls m ON m.id = s.mall_id
       ${whereSql}
       ORDER BY s.updated_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, size, offset)
    .map((row) => hydrateSupplier(row, row.product_count));
  return { total, page: current, pageSize: size, items };
}

export function seedExampleDetailRules() {
  const rows = db
    .prepare(
      `SELECT * FROM suppliers
       WHERE lower(subdomain) = 'allmatch'
          OR name LIKE '%Allmatch%'`
    )
    .all();
  let seeded = 0;
  for (const row of rows) {
    let stored = {};
    try {
      stored = JSON.parse(row.detail_rules_json || "{}");
    } catch {
      stored = {};
    }
    const currentPatterns = Array.isArray(stored.patterns) ? stored.patterns : [];
    const hasStoredPatterns = currentPatterns.length > 0;
    const isPreviousExample =
      JSON.stringify(currentPatterns) === JSON.stringify(ALLMATCH_PREVIOUS_PATTERNS);
    const next = {
      patterns:
        !hasStoredPatterns || isPreviousExample
          ? ALLMATCH_EXAMPLE_RULES.patterns
          : parseDetailRules(stored).patterns,
    };
    const unchanged = JSON.stringify(stored) === JSON.stringify(next);
    if (unchanged) continue;
    db.prepare(`UPDATE suppliers SET detail_rules_json = ?, updated_at = ? WHERE id = ?`).run(
      JSON.stringify(next),
      nowIso(),
      row.id
    );
    seeded += 1;
  }
  return { seeded };
}

function absShopUrl(raw) {
  const value = clean(raw);
  if (!value) return "";
  try {
    return new URL(value, "https://www.alibaba.com/").href;
  } catch {
    return value;
  }
}

function subdomainFromShopUrl(url) {
  try {
    const host = new URL(absShopUrl(url)).hostname.toLowerCase();
    const match =
      host.match(/^([a-z0-9-]+)\.m\.(?:en|trustpass)\.alibaba\.com$/) ||
      host.match(/^([a-z0-9-]+)\.(?:en|trustpass)\.alibaba\.com$/) ||
      host.match(/^([a-z0-9-]+)\.1688\.com$/) ||
      host.match(/^([a-z0-9-]+)\.alibaba\.com$/);
    if (!match) return "";
    if (["www", "sale", "login", "m", "offer", "detail"].includes(match[1])) return "";
    return match[1];
  } catch {
    return "";
  }
}

export function normalizeStore(store) {
  if (!store || typeof store !== "object") return null;
  const shopUrl = absShopUrl(store.url || store.shop_url || store.shopUrl);
  const subdomain = clean(store.subdomain) || subdomainFromShopUrl(shopUrl);
  const name = clean(store.name || store.supplierName || store.companyName);
  const sourceId = clean(store.id || store.source_id || store.supplierId);
  if (!name && !subdomain && !shopUrl && !sourceId) return null;
  return {
    name: name || subdomain || shopUrl || sourceId,
    id: sourceId,
    url: shopUrl,
    subdomain,
  };
}

export function inferStoreFromUrl(sourceUrl, platform = "") {
  const shopUrl = absShopUrl(sourceUrl);
  const subdomain = subdomainFromShopUrl(shopUrl);
  if (!subdomain) return null;
  return {
    name: subdomain,
    id: "",
    subdomain,
    url:
      platform === "1688"
        ? `https://${subdomain}.1688.com/`
        : `https://${subdomain}.en.alibaba.com/`,
  };
}

export function resolveSupplierFromProduct(raw = {}, platform = "") {
  const store =
    normalizeStore(raw.store) ||
    normalizeStore(raw.supplier) ||
    inferStoreFromUrl(raw.sourceUrl || raw.source_url, platform || raw.platform);
  if (!store) return null;
  return upsertSupplier({
    name: store.name,
    platform: platform || raw.platform || "alibaba",
    shop_url: store.url,
    subdomain: store.subdomain,
    source_id: store.id,
  });
}

export async function fetchAlibabaOfferStore(productId) {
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
    return normalizeStore(offerStoreFromJson(await response.json(), productId));
  } catch {
    return null;
  }
}

export async function ensureSupplierForProduct(raw = {}, platform = "") {
  let store =
    normalizeStore(raw.store) ||
    normalizeStore(raw.supplier) ||
    inferStoreFromUrl(raw.sourceUrl || raw.source_url, platform || raw.platform);

  const productId = clean(raw.productId || raw.source_product_id);
  if ((!store || !store.id || !store.url) && (platform || raw.platform) === "alibaba" && productId) {
    const offerStore = await fetchAlibabaOfferStore(productId);
    if (offerStore) {
      store = {
        name: store?.name && store.name !== store.subdomain ? store.name : offerStore.name,
        id: store?.id || offerStore.id,
        url: store?.url || offerStore.url,
        subdomain: store?.subdomain || offerStore.subdomain,
      };
    }
  }

  if (!store) return null;
  const supplier = upsertSupplier({
    name: store.name,
    platform: platform || raw.platform || "alibaba",
    shop_url: store.url,
    subdomain: store.subdomain,
    source_id: store.id,
  });
  touchSupplier(supplier.id);
  return getSupplier(supplier.id);
}

export function touchSupplier(id) {
  if (!id) return;
  db.prepare(`UPDATE suppliers SET updated_at = ? WHERE id = ?`).run(nowIso(), id);
}

export function backfillSuppliersFromProducts() {
  const rows = db
    .prepare(`SELECT id, platform, source_url, source_product_id, details_json, supplier_id FROM products`)
    .all();
  let linked = 0;
  for (const row of rows) {
    const details = parseDetails(row.details_json);
    const supplier = resolveSupplierFromProduct(
      {
        store: details.store,
        platform: row.platform,
        sourceUrl: row.source_url,
        productId: row.source_product_id,
      },
      row.platform
    );
    if (!supplier) continue;
    if (row.supplier_id !== supplier.id) {
      db.prepare(`UPDATE products SET supplier_id = ? WHERE id = ?`).run(supplier.id, row.id);
      linked += 1;
    }
    touchSupplier(supplier.id);
  }
  return { linked, total: rows.length };
}

export async function backfillMissingSuppliers() {
  const rows = db
    .prepare(
      `SELECT id, platform, source_url, source_product_id, details_json, supplier_id
       FROM products
       WHERE supplier_id IS NULL OR supplier_id = ''`
    )
    .all();
  let linked = 0;
  for (const row of rows) {
    const details = parseDetails(row.details_json);
    const supplier = await ensureSupplierForProduct(
      {
        store: details.store,
        platform: row.platform,
        sourceUrl: row.source_url,
        productId: row.source_product_id,
      },
      row.platform
    );
    if (!supplier) continue;
    const nextDetails = {
      ...details,
      store: {
        ...(details.store || {}),
        name: supplier.name,
        id: supplier.source_id || details.store?.id || "",
        subdomain: supplier.subdomain || details.store?.subdomain || "",
        url: supplier.shop_url || details.store?.url || "",
        supplierId: supplier.id,
      },
    };
    db.prepare(`UPDATE products SET supplier_id = ?, details_json = ?, updated_at = ? WHERE id = ?`).run(
      supplier.id,
      JSON.stringify(nextDetails),
      nowIso(),
      row.id
    );
    linked += 1;
  }
  return { linked, total: rows.length };
}

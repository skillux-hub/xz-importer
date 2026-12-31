import { db, getSettings, nowIso, toId } from "./db.js";

function clean(value) {
  return String(value || "").trim();
}

function mallNameFromUrl(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, "");
    if (/halmiva/i.test(host)) return "Halmiva";
    return host || "默认商城";
  } catch {
    return "默认商城";
  }
}

function publicMall(row) {
  if (!row) return null;
  const supplierCount = db
    .prepare(`SELECT COUNT(*) AS c FROM suppliers WHERE mall_id = ?`)
    .get(row.id).c;
  const productCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM products p
       JOIN suppliers s ON s.id = p.supplier_id
       WHERE s.mall_id = ?`
    )
    .get(row.id).c;
  return {
    id: row.id,
    name: row.name,
    apiBaseUrl: row.api_base_url,
    syncPath: row.sync_path || "/api/products/import",
    updatePath: row.update_path || "/api/products/update",
    enabled: Boolean(row.enabled),
    hasApiKey: Boolean(row.api_key),
    supplierCount,
    productCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getMallRecord(id) {
  const mallId = toId(id);
  if (!mallId) return null;
  return db.prepare(`SELECT * FROM malls WHERE id = ?`).get(mallId) || null;
}

export function getMall(id) {
  return publicMall(getMallRecord(id));
}

export function listMalls() {
  return db
    .prepare(`SELECT * FROM malls ORDER BY id ASC`)
    .all()
    .map(publicMall);
}

export function defaultMallIdForNewSupplier() {
  const rows = db.prepare(`SELECT id FROM malls WHERE enabled = 1 ORDER BY id ASC`).all();
  return rows.length === 1 ? rows[0].id : null;
}

function assertMallInput(input, { partial = false } = {}) {
  const name = input.name != null ? clean(input.name) : "";
  const apiBaseUrl = input.apiBaseUrl != null || input.api_base_url != null
    ? clean(input.apiBaseUrl ?? input.api_base_url)
    : "";
  if (!partial && !name) {
    const err = new Error("请填写商城名称");
    err.status = 400;
    throw err;
  }
  if (!partial && !apiBaseUrl) {
    const err = new Error("请填写商城 API 根地址");
    err.status = 400;
    throw err;
  }
  if (apiBaseUrl && !/^https?:\/\//i.test(apiBaseUrl)) {
    const err = new Error("商城 API 根地址需要以 http:// 或 https:// 开头");
    err.status = 400;
    throw err;
  }
  return {
    name,
    apiBaseUrl,
    apiKey: input.apiKey != null || input.api_key != null ? clean(input.apiKey ?? input.api_key) : null,
    syncPath: clean(input.syncPath ?? input.sync_path) || "/api/products/import",
    updatePath: clean(input.updatePath ?? input.update_path) || "/api/products/update",
    enabled: input.enabled == null ? true : Boolean(input.enabled),
  };
}

export function createMall(input = {}) {
  const data = assertMallInput(input);
  const ts = nowIso();
  const inserted = db
    .prepare(
      `INSERT INTO malls(name, api_base_url, api_key, sync_path, update_path, enabled, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?)`
    )
    .run(
      data.name,
      data.apiBaseUrl.replace(/\/+$/, ""),
      data.apiKey || "",
      data.syncPath,
      data.updatePath,
      data.enabled ? 1 : 0,
      ts,
      ts
    );
  return getMall(Number(inserted.lastInsertRowid));
}

export function updateMall(id, patch = {}) {
  const existing = getMallRecord(id);
  if (!existing) {
    const err = new Error("商城不存在");
    err.status = 404;
    throw err;
  }
  const data = assertMallInput(
    {
      name: patch.name ?? existing.name,
      apiBaseUrl: patch.apiBaseUrl ?? patch.api_base_url ?? existing.api_base_url,
      apiKey: patch.apiKey ?? patch.api_key,
      syncPath: patch.syncPath ?? patch.sync_path ?? existing.sync_path,
      updatePath: patch.updatePath ?? patch.update_path ?? existing.update_path,
      enabled: patch.enabled ?? Boolean(existing.enabled),
    },
    { partial: false }
  );
  const nextKey =
    data.apiKey == null || data.apiKey === "" ? existing.api_key || "" : data.apiKey;
  db.prepare(
    `UPDATE malls SET
      name = ?, api_base_url = ?, api_key = ?, sync_path = ?, update_path = ?,
      enabled = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    data.name,
    data.apiBaseUrl.replace(/\/+$/, ""),
    nextKey,
    data.syncPath,
    data.updatePath,
    data.enabled ? 1 : 0,
    nowIso(),
    existing.id
  );
  return getMall(existing.id);
}

export function deleteMall(id) {
  const existing = getMallRecord(id);
  if (!existing) {
    const err = new Error("商城不存在");
    err.status = 404;
    throw err;
  }
  const bound = db.prepare(`SELECT COUNT(*) AS c FROM suppliers WHERE mall_id = ?`).get(existing.id).c;
  if (bound) {
    const err = new Error(`还有 ${bound} 个供应商绑定了该商城，请先改绑后再删除`);
    err.status = 400;
    throw err;
  }
  db.prepare(`UPDATE products SET mall_id = NULL WHERE mall_id = ?`).run(existing.id);
  db.prepare(`DELETE FROM malls WHERE id = ?`).run(existing.id);
  return { id: existing.id };
}

export function migrateLegacyMallSettings() {
  const count = db.prepare(`SELECT COUNT(*) AS c FROM malls`).get().c;
  const settings = getSettings();
  let mallId = null;
  if (!count && settings.mallApiBaseUrl) {
    const created = createMall({
      name: mallNameFromUrl(settings.mallApiBaseUrl),
      apiBaseUrl: settings.mallApiBaseUrl,
      apiKey: settings.mallApiKey || "",
      syncPath: settings.mallSyncPath || "/api/products/import",
      updatePath: settings.mallUpdatePath || "/api/products/update",
      enabled: true,
    });
    mallId = created.id;
  } else {
    mallId = db.prepare(`SELECT id FROM malls ORDER BY id ASC LIMIT 1`).get()?.id || null;
  }
  if (!mallId) return { mallId: null };

  db.prepare(`UPDATE suppliers SET mall_id = ? WHERE mall_id IS NULL`).run(mallId);
  db.prepare(
    `UPDATE products
     SET mall_id = ?
     WHERE mall_id IS NULL
       AND mall_product_id IS NOT NULL
       AND mall_product_id != ''`
  ).run(mallId);
  return { mallId };
}

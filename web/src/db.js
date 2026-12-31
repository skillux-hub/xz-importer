import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_SETTINGS } from "./defaults.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", "data");
const DB_PATH = path.join(DATA_DIR, "mallsync.db");

fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform TEXT NOT NULL,
    source_product_id TEXT,
    source_url TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    images_json TEXT DEFAULT '[]',
    currency TEXT DEFAULT 'USD',
    source_price REAL,
    sell_price REAL,
    shipping_fee REAL DEFAULT 0,
    stock INTEGER DEFAULT 0,
    status TEXT DEFAULT 'draft',
    mall_product_id TEXT,
    last_collected_at TEXT,
    last_price_sync_at TEXT,
    last_stock_sync_at TEXT,
    last_mall_sync_at TEXT,
    price_changed INTEGER DEFAULT 0,
    stock_changed INTEGER DEFAULT 0,
    notes TEXT DEFAULT '',
    details_json TEXT DEFAULT '{}',
    supplier_id INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_products_source
    ON products(platform, source_product_id);

  CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
  CREATE INDEX IF NOT EXISTS idx_products_updated ON products(updated_at);

  CREATE TABLE IF NOT EXISTS skus (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    sku_code TEXT NOT NULL,
    name TEXT DEFAULT '',
    source_price REAL,
    sell_price REAL,
    stock INTEGER DEFAULT 0,
    image TEXT DEFAULT '',
    updated_at TEXT NOT NULL,
    FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE,
    UNIQUE(product_id, sku_code)
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sync_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER,
    type TEXT NOT NULL,
    ok INTEGER NOT NULL,
    message TEXT,
    detail_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_logs_created ON sync_logs(created_at DESC);

  CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    platform TEXT DEFAULT 'alibaba',
    shop_url TEXT DEFAULT '',
    subdomain TEXT DEFAULT '',
    source_id TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    detail_rules_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers(name);
  CREATE INDEX IF NOT EXISTS idx_suppliers_platform ON suppliers(platform);

  CREATE TABLE IF NOT EXISTS malls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    api_base_url TEXT NOT NULL,
    api_key TEXT DEFAULT '',
    sync_path TEXT DEFAULT '/api/products/import',
    update_path TEXT DEFAULT '/api/products/update',
    enabled INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

// 兼容升级：详情扩展字段
try {
  db.exec(`ALTER TABLE products ADD COLUMN details_json TEXT DEFAULT '{}'`);
} catch {
  // column may already exist
}

try {
  db.exec(`ALTER TABLE skus ADD COLUMN image TEXT DEFAULT ''`);
} catch {
  // ignore
}

try {
  db.exec(`ALTER TABLE products ADD COLUMN supplier_id INTEGER`);
} catch {
  // column may already exist
}

try {
  db.exec(`ALTER TABLE suppliers ADD COLUMN detail_rules_json TEXT DEFAULT '{}'`);
} catch {
  // column may already exist
}

try {
  db.exec(`ALTER TABLE suppliers ADD COLUMN mall_id INTEGER`);
} catch {
  // column may already exist
}

try {
  db.exec(`ALTER TABLE products ADD COLUMN mall_id INTEGER`);
} catch {
  // column may already exist
}

function columnType(table, column) {
  try {
    const row = db.prepare(`PRAGMA table_info(${table})`).all().find((item) => item.name === column);
    return String(row?.type || "");
  } catch {
    return "";
  }
}

function tableExists(name) {
  return Boolean(
    db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name)
  );
}

function remapDetailsSupplierId(detailsJson, supplierMap) {
  try {
    const details = JSON.parse(detailsJson || "{}");
    if (details?.store?.supplierId != null) {
      const mapped = supplierMap.get(String(details.store.supplierId));
      if (mapped) details.store.supplierId = mapped;
    }
    return JSON.stringify(details);
  } catch {
    return detailsJson || "{}";
  }
}

function migrateNumericIds() {
  const productsNeed = tableExists("products") && !/INT/i.test(columnType("products", "id"));
  const suppliersNeed = tableExists("suppliers") && !/INT/i.test(columnType("suppliers", "id"));
  const skusNeed = tableExists("skus") && !/INT/i.test(columnType("skus", "id"));
  const logsNeed = tableExists("sync_logs") && !/INT/i.test(columnType("sync_logs", "product_id"));
  if (!productsNeed && !suppliersNeed && !skusNeed && !logsNeed) return;

  const suppliers = tableExists("suppliers")
    ? db.prepare(`SELECT * FROM suppliers ORDER BY created_at ASC, id ASC`).all()
    : [];
  const products = tableExists("products")
    ? db.prepare(`SELECT * FROM products ORDER BY created_at ASC, id ASC`).all()
    : [];
  const skus = tableExists("skus") ? db.prepare(`SELECT * FROM skus ORDER BY id ASC`).all() : [];
  const logs = tableExists("sync_logs")
    ? db.prepare(`SELECT * FROM sync_logs ORDER BY id ASC`).all()
    : [];

  db.exec(`PRAGMA foreign_keys = OFF`);
  db.exec(`BEGIN`);
  try {
    db.exec(`DROP TABLE IF EXISTS skus`);
    db.exec(`DROP TABLE IF EXISTS products`);
    db.exec(`DROP TABLE IF EXISTS suppliers`);
    db.exec(`DROP TABLE IF EXISTS sync_logs`);
    db.exec(`
      CREATE TABLE suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        platform TEXT DEFAULT 'alibaba',
        shop_url TEXT DEFAULT '',
        subdomain TEXT DEFAULT '',
        source_id TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        platform TEXT NOT NULL,
        source_product_id TEXT,
        source_url TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        images_json TEXT DEFAULT '[]',
        currency TEXT DEFAULT 'USD',
        source_price REAL,
        sell_price REAL,
        shipping_fee REAL DEFAULT 0,
        stock INTEGER DEFAULT 0,
        status TEXT DEFAULT 'draft',
        mall_product_id TEXT,
        last_collected_at TEXT,
        last_price_sync_at TEXT,
        last_stock_sync_at TEXT,
        last_mall_sync_at TEXT,
        price_changed INTEGER DEFAULT 0,
        stock_changed INTEGER DEFAULT 0,
        notes TEXT DEFAULT '',
        details_json TEXT DEFAULT '{}',
        supplier_id INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE skus (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL,
        sku_code TEXT NOT NULL,
        name TEXT DEFAULT '',
        source_price REAL,
        sell_price REAL,
        stock INTEGER DEFAULT 0,
        image TEXT DEFAULT '',
        updated_at TEXT NOT NULL,
        FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE,
        UNIQUE(product_id, sku_code)
      );
      CREATE TABLE sync_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER,
        type TEXT NOT NULL,
        ok INTEGER NOT NULL,
        message TEXT,
        detail_json TEXT,
        created_at TEXT NOT NULL
      );
    `);

    const supplierMap = new Map();
    const insertSupplier = db.prepare(
      `INSERT INTO suppliers(name, platform, shop_url, subdomain, source_id, notes, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?)`
    );
    for (const row of suppliers) {
      const result = insertSupplier.run(
        row.name,
        row.platform || "alibaba",
        row.shop_url || "",
        row.subdomain || "",
        row.source_id || "",
        row.notes || "",
        row.created_at,
        row.updated_at
      );
      supplierMap.set(String(row.id), Number(result.lastInsertRowid));
    }

    const productMap = new Map();
    const insertProduct = db.prepare(
      `INSERT INTO products(
        platform, source_product_id, source_url, title, description, images_json, currency,
        source_price, sell_price, shipping_fee, stock, status, mall_product_id,
        last_collected_at, last_price_sync_at, last_stock_sync_at, last_mall_sync_at,
        price_changed, stock_changed, notes, details_json, supplier_id, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    );
    for (const row of products) {
      const supplierId = row.supplier_id != null ? supplierMap.get(String(row.supplier_id)) || null : null;
      const result = insertProduct.run(
        row.platform,
        row.source_product_id,
        row.source_url,
        row.title,
        row.description || "",
        row.images_json || "[]",
        row.currency || "USD",
        row.source_price,
        row.sell_price,
        row.shipping_fee ?? 0,
        row.stock,
        row.status || "draft",
        row.mall_product_id,
        row.last_collected_at,
        row.last_price_sync_at,
        row.last_stock_sync_at,
        row.last_mall_sync_at,
        row.price_changed || 0,
        row.stock_changed || 0,
        row.notes || "",
        remapDetailsSupplierId(row.details_json, supplierMap),
        supplierId,
        row.created_at,
        row.updated_at
      );
      productMap.set(String(row.id), Number(result.lastInsertRowid));
    }

    const insertSku = db.prepare(
      `INSERT INTO skus(product_id, sku_code, name, source_price, sell_price, stock, image, updated_at)
       VALUES(?,?,?,?,?,?,?,?)`
    );
    for (const row of skus) {
      const productId = productMap.get(String(row.product_id));
      if (!productId) continue;
      insertSku.run(
        productId,
        row.sku_code,
        row.name || "",
        row.source_price,
        row.sell_price,
        row.stock,
        row.image || "",
        row.updated_at
      );
    }

    const insertLog = db.prepare(
      `INSERT INTO sync_logs(product_id, type, ok, message, detail_json, created_at)
       VALUES(?,?,?,?,?,?)`
    );
    for (const row of logs) {
      const productId = row.product_id != null ? productMap.get(String(row.product_id)) || null : null;
      insertLog.run(productId, row.type, row.ok, row.message, row.detail_json, row.created_at);
    }

    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_products_source ON products(platform, source_product_id);
      CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
      CREATE INDEX IF NOT EXISTS idx_products_updated ON products(updated_at);
      CREATE INDEX IF NOT EXISTS idx_products_supplier ON products(supplier_id);
      CREATE INDEX IF NOT EXISTS idx_logs_created ON sync_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers(name);
      CREATE INDEX IF NOT EXISTS idx_suppliers_platform ON suppliers(platform);
    `);
    db.exec(`COMMIT`);
  } catch (err) {
    db.exec(`ROLLBACK`);
    throw err;
  } finally {
    db.exec(`PRAGMA foreign_keys = ON`);
  }
}

migrateNumericIds();

try {
  db.exec(`CREATE INDEX IF NOT EXISTS idx_products_supplier ON products(supplier_id)`);
} catch {
  // ignore
}

db.exec(`
  UPDATE products
  SET stock = NULL, last_stock_sync_at = NULL
  WHERE stock = 999
`);

export function nowIso() {
  return new Date().toISOString();
}

export function toId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function readSettingsRow() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'app'").get();
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function getSettings() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'app'").get();
  if (!row) {
    db.prepare(
      `INSERT INTO settings(key, value) VALUES('app', ?)`
    ).run(JSON.stringify(DEFAULT_SETTINGS));
    return { ...DEFAULT_SETTINGS };
  }
  return readSettingsRow();
}

export function setSettings(partial) {
  const next = { ...readSettingsRow(), ...partial };
  db.prepare(
    `INSERT INTO settings(key, value) VALUES('app', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(JSON.stringify(next));
  return next;
}

export function addLog({ productId = null, type, ok, message = "", detail = null }) {
  db.prepare(
    `INSERT INTO sync_logs(product_id, type, ok, message, detail_json, created_at)
     VALUES(?, ?, ?, ?, ?, ?)`
  ).run(
    productId,
    type,
    ok ? 1 : 0,
    message,
    detail ? JSON.stringify(detail) : null,
    nowIso()
  );
}

export function listLogs({
  limit,
  type = "",
  page = 1,
  pageSize = 20,
} = {}) {
  const size = Math.min(100, Math.max(1, Number(pageSize) || Number(limit) || 20));
  const current = Math.max(1, Number(page) || 1);
  const offset = (current - 1) * size;
  const whereSql = type ? "WHERE type = ?" : "";
  const params = type ? [type] : [];

  const total = db
    .prepare(`SELECT COUNT(*) AS c FROM sync_logs ${whereSql}`)
    .get(...params).c;

  const items = db
    .prepare(
      `SELECT * FROM sync_logs ${whereSql}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, size, offset);

  return { total, page: current, pageSize: size, items };
}

export function parseImages(imagesJson) {
  try {
    const arr = JSON.parse(imagesJson || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function parseDetails(detailsJson) {
  try {
    const obj = JSON.parse(detailsJson || "{}");
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}

export function getProduct(id) {
  const productId = toId(id);
  if (!productId) return null;
  const product = db.prepare("SELECT * FROM products WHERE id = ?").get(productId);
  if (!product) return null;
  const skus = db
    .prepare("SELECT * FROM skus WHERE product_id = ? ORDER BY sku_code")
    .all(productId);
  return {
    ...product,
    images: parseImages(product.images_json),
    details: parseDetails(product.details_json),
    skus,
  };
}

export function findBySource(platform, sourceProductId, sourceUrl) {
  if (platform && sourceProductId) {
    const row = db
      .prepare(
        `SELECT id FROM products WHERE platform = ? AND source_product_id = ?`
      )
      .get(platform, String(sourceProductId));
    if (row) return getProduct(row.id);
  }
  if (sourceUrl) {
    const row = db
      .prepare(`SELECT id FROM products WHERE source_url = ?`)
      .get(sourceUrl);
    if (row) return getProduct(row.id);
  }
  return null;
}

function productFilters({ q = "", status = "", platform = "", supplier = "", supplierId = "" } = {}) {
  const where = [];
  const params = [];

  if (q) {
    where.push(`(title LIKE ? OR source_url LIKE ? OR source_product_id LIKE ? OR details_json LIKE ?)`);
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  if (status) {
    where.push(`status = ?`);
    params.push(status);
  }
  if (platform) {
    where.push(`platform = ?`);
    params.push(platform);
  }
  if (supplierId) {
    where.push(`supplier_id = ?`);
    params.push(supplierId);
  } else if (supplier) {
    where.push(`(details_json LIKE ? OR supplier_id IN (SELECT id FROM suppliers WHERE name LIKE ? OR subdomain LIKE ? OR shop_url LIKE ?))`);
    const like = `%${supplier}%`;
    params.push(like, like, like, like);
  }

  return {
    whereSql: where.length ? `WHERE ${where.join(" AND ")}` : "",
    params,
  };
}

function hydrateProductRow(row) {
  return {
    ...row,
    images: parseImages(row.images_json),
    details: parseDetails(row.details_json),
  };
}

export function listProducts({
  q = "",
  status = "",
  platform = "",
  supplier = "",
  supplierId = "",
  page = 1,
  pageSize = 20,
} = {}) {
  const { whereSql, params } = productFilters({ q, status, platform, supplier, supplierId });
  const total = db
    .prepare(`SELECT COUNT(*) AS c FROM products ${whereSql}`)
    .get(...params).c;

  const size = Math.min(100, Math.max(1, Number(pageSize) || 20));
  const current = Math.max(1, Number(page) || 1);
  const offset = Math.max(0, (current - 1) * size);
  const rows = db
    .prepare(
      `SELECT * FROM products ${whereSql}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, size, offset)
    .map(hydrateProductRow);

  return { total, page: current, pageSize: size, items: rows };
}

export function listAllProducts({
  q = "",
  status = "",
  platform = "",
  supplier = "",
  supplierId = "",
} = {}) {
  const { whereSql, params } = productFilters({ q, status, platform, supplier, supplierId });
  return db
    .prepare(
      `SELECT * FROM products ${whereSql}
       ORDER BY id DESC`
    )
    .all(...params)
    .map(hydrateProductRow);
}

export function getDashboard() {
  const counts = db
    .prepare(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft,
        SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready,
        SUM(CASE WHEN status = 'synced' THEN 1 ELSE 0 END) AS synced,
        SUM(CASE WHEN status = 'paused' THEN 1 ELSE 0 END) AS paused,
        SUM(CASE WHEN price_changed = 1 THEN 1 ELSE 0 END) AS price_changed,
        SUM(CASE WHEN stock_changed = 1 THEN 1 ELSE 0 END) AS stock_changed
      FROM products`
    )
    .get();

  const supplierCount = db.prepare(`SELECT COUNT(*) AS c FROM suppliers`).get().c;

  const settings = getSettings();
  const duePrice = db
    .prepare(
      `SELECT COUNT(*) AS c FROM products
       WHERE status != 'paused'
         AND (
           last_price_sync_at IS NULL
           OR last_price_sync_at < ?
         )`
    )
    .get(dueBefore(settings.priceSyncHours)).c;

  const dueStock = db
    .prepare(
      `SELECT COUNT(*) AS c FROM products
       WHERE status != 'paused'
         AND (
           last_stock_sync_at IS NULL
           OR last_stock_sync_at < ?
         )`
    )
    .get(dueBefore(settings.stockSyncHours)).c;

  return { ...counts, duePrice, dueStock, supplierCount, settings };
}

function dueBefore(hours) {
  const h = Math.max(1, Number(hours) || 24);
  return new Date(Date.now() - h * 3600 * 1000).toISOString();
}

export function productsDueForRefresh(kind = "price", limit = 30) {
  const settings = getSettings();
  const hours =
    kind === "stock" ? settings.stockSyncHours : settings.priceSyncHours;
  const column = kind === "stock" ? "last_stock_sync_at" : "last_price_sync_at";
  return db
    .prepare(
      `SELECT id, platform, source_product_id, source_url, title, source_price, stock
       FROM products
       WHERE status != 'paused'
         AND (${column} IS NULL OR ${column} < ?)
       ORDER BY ${column} IS NOT NULL, ${column} ASC
       LIMIT ?`
    )
    .all(dueBefore(hours), limit);
}

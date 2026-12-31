import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  addLog,
  db,
  findBySource,
  getDashboard,
  getProduct,
  getSettings,
  listAllProducts,
  listLogs,
  listProducts,
  nowIso,
  productsDueForRefresh,
  setSettings,
} from "./db.js";
import {
  backfillMissingMoq,
  backfillUnitPrices,
  collectProduct,
  deleteProduct,
  deleteProducts,
  fetchAlibabaOfferMoq,
  recalcAllPrices,
  updateProductFields,
} from "./collect.js";
import {
  pushChangedToMall,
  pushProductPriceToMall,
  pushProductToMall,
  pushProductsToMall,
  pushSupplierToMall,
  testMallConnection,
} from "./mall-sync.js";
import {
  createMall,
  deleteMall,
  listMalls,
  migrateLegacyMallSettings,
  updateMall,
} from "./malls.js";
import {
  applyRefreshData,
  refreshProductById,
  runDueRefresh,
  startRefreshScheduler,
} from "./jobs/refresh.js";
import {
  backfillMissingSuppliers,
  backfillSuppliersFromProducts,
  createSupplier,
  deleteSupplier,
  getSupplier,
  listSuppliers,
  seedExampleDetailRules,
  updateSupplier,
} from "./suppliers.js";
import {
  MEDIA_DIR,
  mediaPublicPayload,
  mediaNeedsRepair,
  queueMissingMediaSync,
  reapplyAllSupplierDetailRules,
  reapplySupplierDetailRules,
  relocateProductMedia,
  syncProductMedia,
} from "./media.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 8787);

app.use(express.json({ limit: "10mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));
app.use(
  "/media",
  express.static(MEDIA_DIR, {
    fallthrough: false,
    index: false,
    maxAge: "1h",
  })
);

function auth(req, res, next) {
  const settings = getSettings();
  if (!settings.apiKey) return next();
  const key = req.headers["x-api-key"] || "";
  const authHeader = req.headers.authorization || "";
  if (key === settings.apiKey || authHeader === `Bearer ${settings.apiKey}`) {
    return next();
  }
  return res.status(401).json({ ok: false, error: "unauthorized" });
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "mallsync-local-db", version: "1.0.0" });
});

app.get("/api/dashboard", auth, (_req, res) => {
  res.json({ ok: true, data: getDashboard() });
});

app.get("/api/settings", auth, (_req, res) => {
  res.json({ ok: true, settings: getSettings() });
});

app.put("/api/settings", auth, (req, res) => {
  const settings = setSettings(req.body || {});
  addLog({ type: "settings", ok: true, message: "更新同步规则/设置" });
  res.json({ ok: true, settings });
});

app.post("/api/settings/recalc-prices", auth, (_req, res) => {
  const result = recalcAllPrices();
  res.json({ ok: true, ...result });
});

app.post("/api/settings/test-mall", auth, async (_req, res) => {
  res.json(await testMallConnection());
});

app.get("/api/malls", auth, (_req, res) => {
  res.json({ ok: true, items: listMalls() });
});

app.post("/api/malls", auth, (req, res) => {
  try {
    const mall = createMall(req.body || {});
    addLog({ type: "mall", ok: true, message: `添加商城：${mall.name}`, detail: { id: mall.id } });
    res.json({ ok: true, mall });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.patch("/api/malls/:id", auth, (req, res) => {
  try {
    const mall = updateMall(req.params.id, req.body || {});
    addLog({ type: "mall", ok: true, message: `更新商城：${mall.name}`, detail: { id: mall.id } });
    res.json({ ok: true, mall });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.delete("/api/malls/:id", auth, (req, res) => {
  try {
    const result = deleteMall(req.params.id);
    addLog({ type: "mall", ok: true, message: "删除商城", detail: result });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.post("/api/malls/:id/test", auth, async (req, res) => {
  res.json(await testMallConnection(req.params.id));
});

/** 扩展采集：先入库本地库 */
app.post("/api/collect", auth, async (req, res) => {
  try {
    const result = await collectProduct(req.body || {});
    res.json({
      ok: true,
      id: result.product.id,
      created: result.created,
      message: result.created ? "已采集到本地库" : "已更新本地库",
      product: mediaPublicPayload(result.product),
      supplier: result.supplier || null,
    });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

/** 兼容旧路径 */
app.post("/api/products/import", auth, async (req, res) => {
  try {
    const result = await collectProduct(req.body || {});
    res.json({
      ok: true,
      id: result.product.id,
      created: result.created,
      message: result.created ? "已采集到本地库" : "已更新本地库",
      product: mediaPublicPayload(result.product),
      supplier: result.supplier || null,
    });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.get("/api/products", auth, (req, res) => {
  const data = listProducts({
    q: req.query.q || "",
    status: req.query.status || "",
    platform: req.query.platform || "",
    supplier: req.query.supplier || "",
    supplierId: req.query.supplierId || "",
    page: req.query.page || 1,
    pageSize: req.query.pageSize || 20,
  });
  res.json({
    ok: true,
    ...data,
    items: (data.items || []).map(mediaPublicPayload),
  });
});

function csvEscape(value) {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

app.get("/api/products/export", auth, (req, res) => {
  const items = listAllProducts({
    q: req.query.q || "",
    status: req.query.status || "",
    platform: req.query.platform || "",
    supplier: req.query.supplier || "",
    supplierId: req.query.supplierId || "",
  });
  const header = [
    "id",
    "platform",
    "supplier_name",
    "supplier_id",
    "product_id",
    "title",
    "source_price",
    "min_price",
    "sell_price",
    "currency",
    "stock",
    "moq",
    "status",
    "source_url",
    "image_url",
  ];
  const lines = [header.join(",")];
  for (const item of items) {
    const store = item.details?.store || {};
    lines.push(
      [
        item.id,
        item.platform,
        store.name || "",
        store.id || "",
        item.source_product_id || "",
        item.title || "",
        item.source_price ?? "",
        item.details?.minPrice ?? "",
        item.sell_price ?? "",
        item.currency || "",
        item.stock ?? "",
        item.details?.moqText || item.details?.moq || "",
        item.status || "",
        item.source_url || "",
        item.details?.media?.remoteImages?.[0] || item.images?.[0] || "",
      ]
        .map(csvEscape)
        .join(",")
    );
  }

  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="mallsync-suppliers-${stamp}.csv"`
  );
  res.send(`\uFEFF${lines.join("\n")}`);
});

app.get("/api/products/lookup", auth, (req, res) => {
  const platform = String(req.query.platform || "");
  const sourceProductId = String(req.query.source_product_id || req.query.productId || "");
  const sourceUrl = String(req.query.source_url || req.query.sourceUrl || "");
  const product = findBySource(platform, sourceProductId, sourceUrl);
  res.json({
    ok: true,
    collected: Boolean(product),
    id: product?.id || null,
    title: product?.title || "",
  });
});

app.get("/api/products/:id", auth, async (req, res) => {
  let product = getProduct(req.params.id);
  if (!product) return res.status(404).json({ ok: false, error: "not found" });
  const media = product.details?.media || {};
  const repairMedia = mediaNeedsRepair(media, product.description);
  const needsMedia =
    req.query.syncMedia !== "0" &&
    (!media.syncedAt || !media.galleryLocal?.length || repairMedia);
  if (needsMedia) {
    try {
      product = await syncProductMedia(product.id, { force: repairMedia });
    } catch {
      product = getProduct(req.params.id);
    }
  }
  if (
    String(product.platform || "").toLowerCase() === "alibaba" &&
    product.source_product_id &&
    (product.details?.moq == null || product.details?.moq === "")
  ) {
    try {
      const offerMoq = await fetchAlibabaOfferMoq(product.source_product_id);
      if (offerMoq?.moq != null) {
        const details = {
          ...(product.details || {}),
          moq: offerMoq.moq,
          moqText: offerMoq.moqText || "",
        };
        db.prepare(`UPDATE products SET details_json = ?, updated_at = ? WHERE id = ?`).run(
          JSON.stringify(details),
          nowIso(),
          product.id
        );
        product = getProduct(product.id);
      }
    } catch {
      // keep original product if offer MOQ lookup fails
    }
  }
  res.json({ ok: true, product: mediaPublicPayload(product) });
});

app.post("/api/products/:id/sync-media", auth, async (req, res) => {
  try {
    const product = await syncProductMedia(req.params.id, { force: true });
    res.json({ ok: true, product: mediaPublicPayload(product) });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.patch("/api/products/:id", auth, (req, res) => {
  try {
    const product = updateProductFields(req.params.id, req.body || {});
    res.json({ ok: true, product });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.post("/api/products/batch-delete", auth, (req, res) => {
  try {
    const result = deleteProducts(req.body?.ids || []);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.delete("/api/products/:id", auth, (req, res) => {
  try {
    deleteProduct(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.post("/api/products/batch-push", auth, async (req, res) => {
  try {
    const result = await pushProductsToMall(req.body?.ids || [], {
      mallId: req.body?.mallId || req.body?.mall_id,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.post("/api/products/:id/push-mall", auth, async (req, res) => {
  try {
    const result = await pushProductToMall(req.params.id, {
      mallId: req.body?.mallId || req.body?.mall_id,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.post("/api/products/:id/refresh", auth, async (req, res) => {
  const result = await refreshProductById(req.params.id);
  res.status(result.ok ? 200 : 400).json(result);
});

/** 扩展/人工回写价格库存 */
app.post("/api/products/:id/refresh-data", auth, async (req, res) => {
  try {
    const applied = applyRefreshData(req.params.id, req.body || {}, {
      source: req.body?.source || "extension",
    });
    const settings = getSettings();
    let mallPrice = null;
    if (applied.product?.mall_product_id) {
      mallPrice = await pushProductPriceToMall(req.params.id);
    }
    if (
      settings.autoPushMallOnChange &&
      (applied.priceChanged || applied.stockChanged) &&
      applied.product.mall_product_id
    ) {
      await pushProductToMall(req.params.id);
    }
    res.json({ ok: true, ...applied, product: getProduct(req.params.id), mallPrice });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.post("/api/mall/push-changed", auth, async (req, res) => {
  const result = await pushChangedToMall(Number(req.body?.limit) || 50);
  res.json({ ok: true, ...result });
});

app.post("/api/suppliers/:id/push-mall", auth, async (req, res) => {
  try {
    const result = await pushSupplierToMall(req.params.id, {
      limit: Number(req.body?.limit) || 0,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.post("/api/refresh/run", auth, async (req, res) => {
  const result = await runDueRefresh({
    kind: req.body?.kind || "both",
    limit: Number(req.body?.limit) || 20,
  });
  res.json({ ok: true, ...result });
});

app.get("/api/refresh/pending", auth, (req, res) => {
  const kind = req.query.kind || "price";
  const items = productsDueForRefresh(kind, Number(req.query.limit) || 30);
  res.json({ ok: true, items });
});

app.get("/api/suppliers", auth, (req, res) => {
  const data = listSuppliers({
    q: req.query.q || "",
    platform: req.query.platform || "",
    page: req.query.page || 1,
    pageSize: req.query.pageSize || 20,
  });
  res.json({ ok: true, ...data });
});

app.post("/api/suppliers", auth, (req, res) => {
  try {
    const supplier = createSupplier(req.body || {});
    reapplySupplierDetailRules(supplier.id);
    res.json({ ok: true, supplier: getSupplier(supplier.id) });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.get("/api/suppliers/:id", auth, (req, res) => {
  const supplier = getSupplier(req.params.id);
  if (!supplier) return res.status(404).json({ ok: false, error: "not found" });
  res.json({ ok: true, supplier });
});

app.patch("/api/suppliers/:id", auth, (req, res) => {
  try {
    const supplier = updateSupplier(req.params.id, req.body || {});
    reapplySupplierDetailRules(supplier.id);
    res.json({ ok: true, supplier: getSupplier(supplier.id) });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.delete("/api/suppliers/:id", auth, (req, res) => {
  try {
    deleteSupplier(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message });
  }
});

app.get("/api/logs", auth, (req, res) => {
  const data = listLogs({
    type: req.query.type || "",
    page: req.query.page || 1,
    pageSize: req.query.pageSize || req.query.limit || 20,
  });
  res.json({ ok: true, ...data });
});

app.use((req, res, next) => {
  if (req.method !== "GET" || req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

backfillSuppliersFromProducts();
migrateLegacyMallSettings();
seedExampleDetailRules();
reapplyAllSupplierDetailRules();
backfillMissingSuppliers()
  .then(() => {
    for (const product of listAllProducts()) relocateProductMedia(product);
    reapplyAllSupplierDetailRules();
  })
  .catch(() => {
    reapplyAllSupplierDetailRules();
  });
backfillMissingMoq().catch(() => {});
backfillUnitPrices().catch(() => {});
db.prepare(
  `UPDATE products SET currency = 'USD', updated_at = ? WHERE lower(platform) = 'alibaba' AND upper(currency) = 'CNY'`
).run(nowIso());
queueMissingMediaSync();

app.listen(PORT, () => {
  console.log(`MallSync local DB + admin: http://localhost:${PORT}`);
  startRefreshScheduler();
});

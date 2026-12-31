const state = {
  page: 1,
  pageSize: 20,
  total: 0,
  logPage: 1,
  logPageSize: 20,
  logTotal: 0,
  supplierPage: 1,
  supplierPageSize: 20,
  supplierTotal: 0,
  supplierId: "",
  editingSupplierId: null,
  currentId: null,
  settings: null,
  selectedIds: new Set(),
};

const $ = (sel) => document.querySelector(sel);

function asId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function iconSvg(name) {
  return `<svg class="icon" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
}

function actionBtn({ kind, icon, label, attrs = "" }) {
  return `<button type="button" class="${kind} icon-btn" title="${esc(label)}" aria-label="${esc(label)}" ${attrs}>${iconSvg(icon)}</button>`;
}

function toast(message, kind = "") {
  const el = $("#toast");
  el.textContent = message;
  el.className = `show ${kind}`;
  setTimeout(() => {
    el.className = "";
  }, 2600);
}

async function api(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  const key = localStorage.getItem("mallsync_api_key") || "";
  if (key) headers["X-API-Key"] = key;

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || data.message || `HTTP ${res.status}`);
  }
  return data;
}

function money(v, currency = "") {
  if (v == null || v === "") return "—";
  return `${currency ? currency + " " : ""}${Number(v).toFixed(2)}`;
}

function formatTime(iso) {
  if (!iso) return "";
  return String(iso).slice(0, 16).replace("T", " ");
}

function formatMoq(p) {
  const details = p?.details || {};
  if (details.moqText) return details.moqText;
  if (details.moq != null && details.moq !== "") return String(details.moq);
  return "未知";
}

function formatStock(p) {
  if (p.stock == null || p.stock === "") return "未知";
  // 历史占位 999 且从未做过库存同步，按未知显示
  if (Number(p.stock) === 999 && !p.last_stock_sync_at) return "未知";
  return esc(p.stock);
}

/** 未同步则不显示时间 */
function looksLikeHtml(value) {
  return /<\/?[a-z][\s\S]*>/i.test(String(value || ""));
}

function sanitizeDescHtml(html) {
  const wrap = document.createElement("div");
  wrap.innerHTML = String(html || "");
  wrap.querySelectorAll("script,style,iframe,object,embed,link,meta").forEach((el) => el.remove());
  wrap.querySelectorAll("*").forEach((el) => {
    [...el.attributes].forEach((attr) => {
      const name = attr.name.toLowerCase();
      const value = String(attr.value || "");
      if (name.startsWith("on") || /javascript:/i.test(value)) {
        el.removeAttribute(attr.name);
      }
      if ((name === "src" || name === "href") && value && !/^(https?:|\/media\/|data:image\/)/i.test(value) && !value.startsWith("//")) {
        el.removeAttribute(attr.name);
      }
    });
  });
  return wrap.innerHTML;
}

function renderDescription(description) {
  const raw = String(description || "").trim();
  if (!raw) return `<div class="desc empty">暂无详情描述</div>`;
  if (looksLikeHtml(raw)) return `<div class="desc html">${sanitizeDescHtml(raw)}</div>`;
  return `<div class="desc">${esc(raw)}</div>`;
}

function formatSyncTimes(p) {
  const lines = [];
  if (p.last_price_sync_at) lines.push(`价: ${esc(formatTime(p.last_price_sync_at))}`);
  if (p.last_stock_sync_at) lines.push(`库: ${esc(formatTime(p.last_stock_sync_at))}`);
  if (p.last_mall_sync_at) lines.push(`商城: ${esc(formatTime(p.last_mall_sync_at))}`);
  if (!lines.length) return "";
  return `${lines.join("<br/>")}<br/>`;
}

function esc(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/* mobile sidebar */
function isMobileNav() {
  return window.matchMedia("(max-width: 960px)").matches;
}

function setSidebarOpen(open) {
  const sidebar = $("#app-sidebar");
  const backdrop = $("#sidebar-backdrop");
  const toggle = $("#btn-menu-toggle");
  if (!sidebar) return;
  document.body.classList.toggle("sidebar-open", open);
  sidebar.classList.toggle("is-open", open);
  if (backdrop) {
    backdrop.hidden = !open;
    backdrop.classList.toggle("show", open);
  }
  if (toggle) {
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-label", open ? "关闭菜单" : "打开菜单");
  }
  document.body.style.overflow = open && isMobileNav() ? "hidden" : "";
}

function closeSidebar() {
  setSidebarOpen(false);
}

$("#btn-menu-toggle")?.addEventListener("click", () => {
  setSidebarOpen(!document.body.classList.contains("sidebar-open"));
});
$("#sidebar-backdrop")?.addEventListener("click", closeSidebar);
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeSidebar();
});
window.addEventListener("resize", () => {
  if (!isMobileNav()) closeSidebar();
});

/* tabs */
document.querySelectorAll("nav button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("nav button").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    $(`#tab-${btn.dataset.tab}`).classList.add("active");
    if (btn.dataset.tab === "dashboard") loadDashboard();
    if (btn.dataset.tab === "products") loadProducts();
    if (btn.dataset.tab === "suppliers") loadSuppliers();
    if (btn.dataset.tab === "rules" || btn.dataset.tab === "mall") loadSettings();
    if (btn.dataset.tab === "logs") loadLogs();
    if (isMobileNav()) closeSidebar();
  });
});

async function loadDashboard() {
  const { data } = await api("/api/dashboard");
  const cards = [
    ["商品总数", data.total || 0],
    ["供应商", data.supplierCount || 0],
    ["待推送 ready", data.ready || 0],
    ["已推商城", data.synced || 0],
    ["价格有变更", data.price_changed || 0],
    ["库存有变更", data.stock_changed || 0],
    ["到期需刷价格", data.duePrice || 0],
    ["到期需刷库存", data.dueStock || 0],
    ["暂停", data.paused || 0],
  ];
  $("#stat-grid").innerHTML = cards
    .map(
      ([label, value]) =>
        `<div class="stat"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div></div>`
    )
    .join("");
}

function updateBatchDeleteButton() {
  const btn = $("#btn-batch-delete");
  if (!btn) return;
  const count = state.selectedIds.size;
  btn.disabled = count === 0;
  const label = count ? `批量删除 (${count})` : "批量删除";
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.innerHTML = `${iconSvg("trash")}${count ? `<span class="icon-badge">${count}</span>` : ""}`;
}

function syncCheckAllState() {
  const boxes = [...document.querySelectorAll(".product-check")];
  const checkAll = $("#check-all-products");
  if (!checkAll) return;
  if (!boxes.length) {
    checkAll.checked = false;
    checkAll.indeterminate = false;
    return;
  }
  const checkedCount = boxes.filter((el) => el.checked).length;
  checkAll.checked = checkedCount === boxes.length;
  checkAll.indeterminate = checkedCount > 0 && checkedCount < boxes.length;
}

async function loadProducts() {
  const q = $("#q").value.trim();
  const platform = $("#filter-platform").value;
  const status = $("#filter-status").value;
  const supplier = $("#filter-supplier")?.value.trim() || "";
  const params = new URLSearchParams({
    q,
    platform,
    status,
    supplier,
    supplierId: state.supplierId || "",
    page: String(state.page),
    pageSize: String(state.pageSize),
  });
  const data = await api(`/api/products?${params}`);
  state.total = data.total;
  $("#page-info").textContent = `第 ${data.page} 页 / 共 ${data.total} 条`;

  const pageIds = new Set((data.items || []).map((p) => asId(p.id)).filter(Boolean));
  state.selectedIds = new Set([...state.selectedIds].filter((id) => pageIds.has(id)));

  $("#product-rows").innerHTML = (data.items || [])
    .map((p) => {
      const img = p.images?.[0] || "";
      const flags = [
        p.price_changed ? "价变" : "",
        p.stock_changed ? "库变" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const checked = state.selectedIds.has(asId(p.id)) ? "checked" : "";
      return `<tr>
        <td class="col-check">
          <input type="checkbox" class="product-check" data-id="${esc(p.id)}" ${checked} />
        </td>
        <td class="col-product">
          <div class="product-cell" data-open="${esc(p.id)}" role="button" tabindex="0">
            <img src="${esc(img)}" alt="" />
            <div class="product-copy">
              <div class="title" title="${esc(p.title)}">${esc(p.title)}</div>
              <div class="meta">${esc(p.platform)}${p.details?.store?.name ? ` · ${esc(p.details.store.name)}` : ""} · <a href="${esc(p.source_url)}" target="_blank" rel="noreferrer">原链接</a></div>
            </div>
          </div>
        </td>
        <td>${money(p.source_price, p.currency)}<br/><span class="meta">最低 ${money(p.details?.minPrice, p.currency)}</span><br/><strong>${money(p.sell_price, p.currency)}</strong></td>
        <td>${esc(formatMoq(p))}</td>
        <td>${formatStock(p)}</td>
        <td><span class="badge ${esc(p.status)}">${esc(p.status)}</span></td>
        <td class="meta">
          ${formatSyncTimes(p)}
          ${flags ? `<strong>${esc(flags)}</strong>` : ""}
        </td>
        <td>
          <div class="row-actions">
            ${actionBtn({ kind: "secondary", icon: "refresh", label: "刷新", attrs: `data-refresh="${esc(p.id)}"` })}
            ${actionBtn({ kind: "primary", icon: "upload", label: "推商城", attrs: `data-push="${esc(p.id)}"` })}
            ${actionBtn({ kind: "danger", icon: "trash", label: "删除", attrs: `data-delete="${esc(p.id)}"` })}
          </div>
        </td>
      </tr>`;
    })
    .join("") || `<tr><td colspan="8">暂无商品，请用 Chrome 扩展采集入库</td></tr>`;

  syncCheckAllState();
  updateBatchDeleteButton();
}

async function deleteOneProduct(id, { closeDetail = false } = {}) {
  id = asId(id);
  if (!id) return;
  if (!confirm("确定删除该商品？此操作不可恢复。")) return;
  await api(`/api/products/${id}`, { method: "DELETE" });
  state.selectedIds.delete(id);
  if (closeDetail) {
    state.currentId = null;
    $("#detail-dialog")?.close();
  }
  toast("已删除", "ok");
  await loadProducts();
}

async function deleteSelectedProducts() {
  const ids = [...state.selectedIds];
  if (!ids.length) return;
  if (!confirm(`确定删除选中的 ${ids.length} 个商品？此操作不可恢复。`)) return;
  const result = await api(`/api/products/batch-delete`, {
    method: "POST",
    body: JSON.stringify({ ids }),
  });
  state.selectedIds.clear();
  toast(`已删除 ${result.deleted} 个商品`, "ok");
  await loadProducts();
}

$("#product-rows").addEventListener("click", async (e) => {
  if (e.target.closest("a")) return;
  const openId = e.target.closest("[data-open]")?.dataset.open;
  const refreshId = e.target.closest("[data-refresh]")?.dataset.refresh;
  const pushId = e.target.closest("[data-push]")?.dataset.push;
  const deleteId = e.target.closest("[data-delete]")?.dataset.delete;
  try {
    if (openId) return openDetail(openId);
    if (refreshId) {
      await api(`/api/products/${refreshId}/refresh`, { method: "POST", body: "{}" });
      toast("已触发价格/库存刷新", "ok");
      loadProducts();
    }
    if (pushId) {
      await api(`/api/products/${pushId}/push-mall`, { method: "POST", body: "{}" });
      toast("已推送到商城", "ok");
      loadProducts();
    }
    if (deleteId) await deleteOneProduct(deleteId);
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#product-rows").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const cell = e.target.closest("[data-open]");
  if (!cell || e.target.closest("a")) return;
  e.preventDefault();
  openDetail(cell.dataset.open).catch((err) => toast(err.message, "error"));
});

$("#product-rows").addEventListener("change", (e) => {
  const box = e.target.closest(".product-check");
  if (!box) return;
  const id = asId(box.dataset.id);
  if (!id) return;
  if (box.checked) state.selectedIds.add(id);
  else state.selectedIds.delete(id);
  syncCheckAllState();
  updateBatchDeleteButton();
});

$("#check-all-products")?.addEventListener("change", (e) => {
  const checked = e.target.checked;
  document.querySelectorAll(".product-check").forEach((box) => {
    box.checked = checked;
    const id = asId(box.dataset.id);
    if (!id) return;
    if (checked) state.selectedIds.add(id);
    else state.selectedIds.delete(id);
  });
  updateBatchDeleteButton();
});

$("#btn-batch-delete")?.addEventListener("click", () => {
  deleteSelectedProducts().catch((err) => toast(err.message, "error"));
});

async function openDetail(id) {
  state.currentId = asId(id);
  if (!state.currentId) return;
  $("#detail-title").textContent = "商品详情";
  $("#detail-body").innerHTML = `<div class="detail-loading">正在同步商品图和详情…</div>`;
  $("#detail-dialog").showModal();
  let product;
  try {
    ({ product } = await api(`/api/products/${id}`));
  } catch (err) {
    $("#detail-body").innerHTML = `<div class="detail-loading">${esc(err.message)}</div>`;
    return;
  }
  $("#detail-title").textContent = product.title;
  const details = product.details || {};
  const media = details.media || {};
  const gallery = (
    media.galleryLocal?.length ? media.galleryLocal : product.images || []
  ).filter((src) => src && !String(src).includes("/desc/"));
  const skuRows = (product.skus || [])
    .map(
      (s) =>
        `<tr><td>${esc(s.sku_code)}</td><td>${esc(s.name)}</td><td>${esc(s.source_price ?? "")}</td><td>${esc(s.stock ?? "未知")}</td></tr>`
    )
    .join("");
  const specRows = (details.specs || [])
    .map((s) => `<li><strong>${esc(s.name)}:</strong> ${esc(s.value)}</li>`)
    .join("");

  $("#detail-body").innerHTML = `
    <div class="detail-grid">
      <div class="detail-gallery">
        <div class="detail-label">商品展示图</div>
        <img id="detail-main-image" src="${esc(gallery[0] || "")}" alt="" />
        ${
          gallery.length > 1
            ? `<div class="detail-thumbs">${gallery
                .map(
                  (src, index) =>
                    `<button type="button" class="detail-thumb${index === 0 ? " active" : ""}" data-src="${esc(src)}"><img src="${esc(src)}" alt="" /></button>`
                )
                .join("")}</div>`
            : ""
        }
      </div>
      <div class="detail-fields">
        <label class="full">标题<input id="d-title" value="${esc(product.title)}" /></label>
        <label>一件价<input id="d-source-price" type="number" step="0.01" value="${esc(product.source_price ?? "")}" /></label>
        <label>最低价<input id="d-min-price" value="${esc(product.details?.minPrice ?? "")}" readonly /></label>
        <label>售价<input id="d-sell-price" type="number" step="0.01" value="${esc(product.sell_price ?? "")}" /></label>
        <label>库存<input id="d-stock" type="number" step="1" value="${esc(product.stock ?? "")}" placeholder="未知" /></label>
        <label>MOQ<input id="d-moq" value="${esc(formatMoq(product))}" readonly /></label>
        <label>运费<input id="d-shipping" type="number" step="0.01" value="${esc(product.shipping_fee ?? 0)}" /></label>
        <label>状态
          <select id="d-status">
            ${["draft", "ready", "synced", "paused", "error"]
              .map(
                (s) =>
                  `<option value="${s}" ${product.status === s ? "selected" : ""}>${s}</option>`
              )
              .join("")}
          </select>
        </label>
        <label class="full">原链接
          <input id="d-url" value="${esc(product.source_url)}" readonly />
        </label>
        <label class="full">店铺 / 销量 / 评分
          <input value="${esc([details.store?.name, details.orders, details.rating].filter((x) => x != null && x !== "").join(" · "))}" readonly />
        </label>
        <label class="full">备注<textarea id="d-notes" rows="2">${esc(product.notes || "")}</textarea></label>
        <label class="full">商城 ID<input id="d-mall-id" value="${esc(product.mall_product_id || "")}" readonly /></label>
      </div>
    </div>
    ${
      skuRows
        ? `<div class="detail-extra"><h3>SKU</h3><table><thead><tr><th>编码</th><th>规格</th><th>原价</th><th>库存</th></tr></thead><tbody>${skuRows}</tbody></table></div>`
        : ""
    }
    ${specRows ? `<div class="detail-extra"><h3>属性</h3><ul>${specRows}</ul></div>` : ""}
    <div class="detail-extra">
      <h3>详情描述</h3>
      ${renderDescription(product.description)}
    </div>
  `;
  $("#detail-body").querySelectorAll(".detail-thumb").forEach((btn) => {
    btn.addEventListener("click", () => {
      const main = $("#detail-main-image");
      if (main) main.src = btn.dataset.src || "";
      $("#detail-body").querySelectorAll(".detail-thumb").forEach((el) => el.classList.remove("active"));
      btn.classList.add("active");
    });
  });
}

$("#detail-save").addEventListener("click", async () => {
  if (!state.currentId) return;
  try {
    await api(`/api/products/${state.currentId}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: $("#d-title").value,
        source_price: Number($("#d-source-price").value),
        sell_price: Number($("#d-sell-price").value),
        stock: Number($("#d-stock").value),
        shipping_fee: Number($("#d-shipping").value),
        status: $("#d-status").value,
        notes: $("#d-notes").value,
      }),
    });
    toast("已保存", "ok");
    $("#detail-dialog").close();
    loadProducts();
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#detail-refresh").addEventListener("click", async () => {
  if (!state.currentId) return;
  try {
    await api(`/api/products/${state.currentId}/refresh`, {
      method: "POST",
      body: "{}",
    });
    toast("刷新完成", "ok");
    openDetail(state.currentId);
    loadProducts();
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#detail-push").addEventListener("click", async () => {
  if (!state.currentId) return;
  try {
    await api(`/api/products/${state.currentId}/push-mall`, {
      method: "POST",
      body: "{}",
    });
    toast("已推送商城", "ok");
    openDetail(state.currentId);
    loadProducts();
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#detail-delete")?.addEventListener("click", async () => {
  if (!state.currentId) return;
  try {
    await deleteOneProduct(state.currentId, { closeDetail: true });
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#btn-search").addEventListener("click", () => {
  state.page = 1;
  state.supplierId = "";
  loadProducts().catch((e) => toast(e.message, "error"));
});

$("#btn-refresh-products")?.addEventListener("click", () => {
  loadProducts()
    .then(() => toast("商品列表已刷新", "ok"))
    .catch((e) => toast(e.message, "error"));
});

$("#btn-refresh-dashboard")?.addEventListener("click", () => {
  loadDashboard()
    .then(() => toast("总览已刷新", "ok"))
    .catch((e) => toast(e.message, "error"));
});

$("#btn-export-products")?.addEventListener("click", async () => {
  try {
    const params = new URLSearchParams({
      q: $("#q").value.trim(),
      platform: $("#filter-platform").value,
      status: $("#filter-status").value,
      supplier: $("#filter-supplier")?.value.trim() || "",
      supplierId: state.supplierId || "",
    });
    const headers = {};
    const key = localStorage.getItem("mallsync_api_key") || "";
    if (key) headers["X-API-Key"] = key;
    const res = await fetch(`/api/products/export?${params}`, { headers });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = `mallsync-suppliers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(href);
    toast("已导出 CSV", "ok");
  } catch (err) {
    toast(err.message, "error");
  }
});
$("#prev-page").addEventListener("click", () => {
  if (state.page > 1) {
    state.page -= 1;
    loadProducts().catch((e) => toast(e.message, "error"));
  }
});
$("#next-page").addEventListener("click", () => {
  if (state.page * state.pageSize < state.total) {
    state.page += 1;
    loadProducts().catch((e) => toast(e.message, "error"));
  }
});

function fillForm(form, settings) {
  [...form.elements].forEach((el) => {
    if (!el.name) return;
    if (el.type === "checkbox") {
      el.checked = Boolean(settings[el.name]);
    } else if (settings[el.name] != null) {
      el.value = settings[el.name];
    }
  });
}

function readForm(form) {
  const data = {};
  [...form.elements].forEach((el) => {
    if (!el.name) return;
    if (el.type === "checkbox") data[el.name] = el.checked;
    else if (el.type === "number") data[el.name] = Number(el.value);
    else data[el.name] = el.value;
  });
  return data;
}

async function loadSettings() {
  const { settings } = await api("/api/settings");
  state.settings = settings;
  fillForm($("#rules-form"), settings);
  fillForm($("#mall-form"), settings);
  if (settings.apiKey) localStorage.setItem("mallsync_api_key", settings.apiKey);
}

$("#btn-save-rules").addEventListener("click", async () => {
  try {
    await api("/api/settings", {
      method: "PUT",
      body: JSON.stringify(readForm($("#rules-form"))),
    });
    toast("规则已保存", "ok");
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#btn-recalc").addEventListener("click", async () => {
  try {
    const data = await api("/api/settings/recalc-prices", {
      method: "POST",
      body: "{}",
    });
    toast(`已重算 ${data.count} 个商品售价`, "ok");
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#btn-save-mall").addEventListener("click", async () => {
  try {
    const payload = readForm($("#mall-form"));
    await api("/api/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    if (payload.apiKey) localStorage.setItem("mallsync_api_key", payload.apiKey);
    toast("商城配置已保存", "ok");
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#btn-test-mall").addEventListener("click", async () => {
  try {
    const data = await api("/api/settings/test-mall", { method: "POST", body: "{}" });
    toast(data.ok ? "商城连接成功" : data.error || "连接失败", data.ok ? "ok" : "error");
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#btn-run-refresh").addEventListener("click", async () => {
  try {
    const data = await api("/api/refresh/run", {
      method: "POST",
      body: JSON.stringify({ kind: "both", limit: 20 }),
    });
    toast(`刷新完成 ${data.count} 条`, "ok");
    loadDashboard();
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#btn-push-changed").addEventListener("click", async () => {
  try {
    const data = await api("/api/mall/push-changed", {
      method: "POST",
      body: JSON.stringify({ limit: 50 }),
    });
    toast(`已处理推送 ${data.count} 条`, "ok");
    loadDashboard();
  } catch (err) {
    toast(err.message, "error");
  }
});

async function loadLogs() {
  const params = new URLSearchParams({
    page: String(state.logPage),
    pageSize: String(state.logPageSize),
  });
  const data = await api(`/api/logs?${params}`);
  state.logTotal = data.total || 0;
  const totalPages = Math.max(1, Math.ceil(state.logTotal / state.logPageSize) || 1);
  if (state.logPage > totalPages) {
    state.logPage = totalPages;
    return loadLogs();
  }

  $("#log-page-info").textContent = `第 ${data.page} 页 / 共 ${state.logTotal} 条`;
  $("#log-prev-page").disabled = state.logPage <= 1;
  $("#log-next-page").disabled = state.logPage * state.logPageSize >= state.logTotal;

  $("#log-rows").innerHTML =
    (data.items || [])
      .map(
        (l) => `<tr>
        <td>${esc((l.created_at || "").replace("T", " ").slice(0, 19))}</td>
        <td>${esc(l.type)}</td>
        <td>${l.ok ? "成功" : "失败"}</td>
        <td>${esc(l.message || "")}</td>
        <td>${esc(l.product_id || "")}</td>
      </tr>`
      )
      .join("") || `<tr><td colspan="5">暂无日志</td></tr>`;
}

$("#btn-refresh-logs").addEventListener("click", () => {
  loadLogs().catch((e) => toast(e.message, "error"));
});
$("#log-prev-page").addEventListener("click", () => {
  if (state.logPage > 1) {
    state.logPage -= 1;
    loadLogs().catch((e) => toast(e.message, "error"));
  }
});
$("#log-next-page").addEventListener("click", () => {
  if (state.logPage * state.logPageSize < state.logTotal) {
    state.logPage += 1;
    loadLogs().catch((e) => toast(e.message, "error"));
  }
});

function openSupplierDialog(supplier = null) {
  state.editingSupplierId = supplier?.id || null;
  $("#supplier-dialog-title").textContent = supplier ? "编辑供应商" : "添加供应商";
  const form = $("#supplier-form");
  form.reset();
  if (supplier) {
    form.name.value = supplier.name || "";
    form.platform.value = supplier.platform || "alibaba";
    form.subdomain.value = supplier.subdomain || "";
    form.shop_url.value = supplier.shop_url || "";
    form.source_id.value = supplier.source_id || "";
    form.notes.value = supplier.notes || "";
    form.detail_patterns.value = (supplier.detail_rules?.patterns || []).join("\n");
  }
  $("#supplier-dialog").showModal();
}

async function loadSuppliers() {
  const params = new URLSearchParams({
    q: $("#supplier-q")?.value.trim() || "",
    platform: $("#supplier-platform")?.value || "",
    page: String(state.supplierPage),
    pageSize: String(state.supplierPageSize),
  });
  const data = await api(`/api/suppliers?${params}`);
  state.supplierTotal = data.total || 0;
  const totalPages = Math.max(1, Math.ceil(state.supplierTotal / state.supplierPageSize) || 1);
  if (state.supplierPage > totalPages) {
    state.supplierPage = totalPages;
    return loadSuppliers();
  }
  $("#supplier-page-info").textContent = `第 ${data.page} 页 / 共 ${state.supplierTotal} 条`;
  $("#supplier-prev-page").disabled = state.supplierPage <= 1;
  $("#supplier-next-page").disabled =
    state.supplierPage * state.supplierPageSize >= state.supplierTotal;

  $("#supplier-rows").innerHTML =
    (data.items || [])
      .map((s) => {
        const shop = s.shop_url
          ? `<a href="${esc(s.shop_url)}" target="_blank" rel="noreferrer">${esc(s.subdomain || s.shop_url)}</a>`
          : esc(s.subdomain || "—");
        return `<tr>
          <td>
            <div class="title">${esc(s.name)}</div>
            <div class="meta">${esc(s.source_id || "未填平台 ID")}</div>
          </td>
          <td>${esc(s.platform || "")}</td>
          <td>${shop}</td>
          <td>${esc(s.product_count || 0)}</td>
          <td class="meta">${esc(formatTime(s.updated_at))}</td>
          <td>
            <div class="row-actions">
              ${actionBtn({
                kind: "secondary",
                icon: "package",
                label: "商品",
                attrs: `data-supplier-products="${esc(s.id)}" data-supplier-name="${esc(s.name)}"`,
              })}
              ${actionBtn({ kind: "secondary", icon: "pencil", label: "编辑", attrs: `data-supplier-edit="${esc(s.id)}"` })}
              ${actionBtn({ kind: "danger", icon: "trash", label: "删除", attrs: `data-supplier-delete="${esc(s.id)}"` })}
            </div>
          </td>
        </tr>`;
      })
      .join("") || `<tr><td colspan="6">暂无供应商，可点击右上角添加，或先用扩展采集店铺商品</td></tr>`;
}

$("#btn-refresh-suppliers")?.addEventListener("click", () => {
  loadSuppliers()
    .then(() => toast("供应商列表已刷新", "ok"))
    .catch((e) => toast(e.message, "error"));
});
$("#btn-add-supplier")?.addEventListener("click", () => openSupplierDialog());
$("#btn-search-suppliers")?.addEventListener("click", () => {
  state.supplierPage = 1;
  loadSuppliers().catch((e) => toast(e.message, "error"));
});
$("#supplier-prev-page")?.addEventListener("click", () => {
  if (state.supplierPage > 1) {
    state.supplierPage -= 1;
    loadSuppliers().catch((e) => toast(e.message, "error"));
  }
});
$("#supplier-next-page")?.addEventListener("click", () => {
  if (state.supplierPage * state.supplierPageSize < state.supplierTotal) {
    state.supplierPage += 1;
    loadSuppliers().catch((e) => toast(e.message, "error"));
  }
});

$("#supplier-save")?.addEventListener("click", async () => {
  const form = $("#supplier-form");
  const payload = {
    name: form.name.value.trim(),
    platform: form.platform.value,
    subdomain: form.subdomain.value.trim(),
    shop_url: form.shop_url.value.trim(),
    source_id: form.source_id.value.trim(),
    notes: form.notes.value.trim(),
    detail_rules: {
      patterns: form.detail_patterns.value,
    },
  };
  if (!payload.name) {
    toast("请填写供应商名称", "error");
    return;
  }
  try {
    if (state.editingSupplierId) {
      await api(`/api/suppliers/${state.editingSupplierId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      toast("供应商已更新", "ok");
    } else {
      await api("/api/suppliers", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      toast("供应商已添加", "ok");
    }
    $("#supplier-dialog").close();
    await loadSuppliers();
  } catch (err) {
    toast(err.message, "error");
  }
});

$("#supplier-rows")?.addEventListener("click", async (e) => {
  const productsBtn = e.target.closest("[data-supplier-products]");
  if (productsBtn) {
    state.supplierId = productsBtn.dataset.supplierProducts;
    state.page = 1;
    $("#filter-supplier").value = productsBtn.dataset.supplierName || "";
    document.querySelectorAll("nav button").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    document.querySelector('nav button[data-tab="products"]').classList.add("active");
    $("#tab-products").classList.add("active");
    loadProducts().catch((err) => toast(err.message, "error"));
    return;
  }

  const editId = e.target.closest("[data-supplier-edit]")?.dataset.supplierEdit;
  if (editId) {
    try {
      const { supplier } = await api(`/api/suppliers/${editId}`);
      openSupplierDialog(supplier);
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  const deleteId = e.target.closest("[data-supplier-delete]")?.dataset.supplierDelete;
  if (!deleteId) return;
  if (!confirm("确定删除该供应商？关联商品会保留，但不再归属此供应商。")) return;
  try {
    await api(`/api/suppliers/${deleteId}`, { method: "DELETE" });
    toast("已删除供应商", "ok");
    await loadSuppliers();
  } catch (err) {
    toast(err.message, "error");
  }
});

loadDashboard().catch((e) => toast(e.message, "error"));
loadSettings().catch(() => {});

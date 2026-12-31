import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, getProduct, listAllProducts, nowIso } from "./db.js";
import { getSupplier } from "./suppliers.js";
import { applyDetailRules, hasDetailRules, parseDetailRules } from "./detail-rules.js";
import {
  excludeImageUrls,
  extractHtmlImageUrls,
  imageFingerprint,
  parseAlibabaDetailHtml,
  parseDescApiText,
  stripSkippedDescriptionModules,
} from "./alibaba-detail.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MEDIA_DIR = path.join(__dirname, "..", "data", "media");

fs.mkdirSync(MEDIA_DIR, { recursive: true });

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const pending = new Map();
const queue = [];
let pumping = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeSegment(value, fallback = "unknown") {
  const text = String(value || "")
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 80);
  return text || fallback;
}

function absUrl(raw, base = "https://www.alibaba.com/") {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    return new URL(value, base).href;
  } catch {
    return "";
  }
}

function stripSizeSuffix(url) {
  return String(url || "").replace(
    /(_\d+x\d+(?:xz)?(?:q\d+)?\.(?:jpg|jpeg|png|webp|gif))(?:_\.(?:webp|jpg|png))?$/i,
    ""
  ).replace(/\.(jpg|jpeg|png|webp|gif)_\d+x\d+[^.]*\.\1$/i, ".$1");
}

function originalImageUrl(url) {
  let next = absUrl(url);
  if (!next) return "";
  next = next.replace(/\/@sc\d+\//i, "/@sc04/");
  next = next.replace(/\.(jpg|jpeg|png|webp|gif)_\d+x\d+[^/?#]*\.\1/gi, ".$1");
  next = next.replace(/_\d+x\d+(?:xz)?(?:q\d+)?(?=\.(?:jpg|jpeg|png|webp|gif)(?:$|\?))/i, "");
  return next;
}

function isPlaceholderImage(url) {
  const value = String(url || "");
  if (!value) return true;
  return (
    /\/@img\/imgextra\//i.test(value) ||
    /tps-\d+-\d+/i.test(value) ||
    /logo|avatar|sprite|icon/i.test(value) ||
    /\.svg(?:$|\?)/i.test(value)
  );
}

function isLocalMediaUrl(url) {
  const value = String(url || "");
  return (
    value.startsWith("/media/") ||
    /\/media\/[^"'\\\s>]+\/(?:gallery|desc)\//i.test(value) ||
    /(?:localhost|127\.0\.0\.1):\d+\/media\//i.test(value)
  );
}

function isProductImage(url) {
  const value = String(url || "");
  if (!value || isPlaceholderImage(value) || isLocalMediaUrl(value)) return false;
  return /alicdn\.com|aliexpress-media\.com|1688\.com|\/kf\//i.test(value) || /^https?:/i.test(value);
}

function uniqueUrls(list) {
  const seen = new Set();
  const out = [];
  for (const item of list || []) {
    const url = originalImageUrl(item);
    const key = imageFingerprint(url);
    if (!url || !isProductImage(url) || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(url);
  }
  return out;
}

function descImageUrls(media, description) {
  return uniqueUrls([
    ...(media?.descRemoteImages || []),
    ...extractHtmlImageUrls(description || media?.descriptionLocal || media?.remoteDescription || ""),
  ]);
}

export function galleryMixedWithDesc(media, description) {
  const gallery = media?.remoteImages || [];
  if (!gallery.length) return false;
  const desc = new Set(descImageUrls(media, description).map(imageFingerprint).filter(Boolean));
  if (!desc.size) return false;
  return gallery.some((url) => desc.has(imageFingerprint(url)));
}

export function mediaNeedsRepair(media, description) {
  if (galleryMixedWithDesc(media, description)) return true;
  const desc = String(description || media?.descriptionLocal || "");
  const remote = String(media?.remoteDescription || "");
  if (/\/desc\//.test(desc) && !(media?.descLocal || []).length) return true;
  if (isLocalMediaUrl(remote) || /\/media\//.test(remote)) return true;
  if ((media?.descRemoteImages || []).some((url) => isLocalMediaUrl(url))) return true;
  return false;
}

function galleryOnlyImages(product) {
  const media = product?.details?.media || {};
  const desc = new Set(descImageUrls(media, product?.description).map(imageFingerprint).filter(Boolean));
  const locals = media.galleryLocal || [];
  const remotes = media.remoteImages || [];
  if (locals.length && remotes.length === locals.length) {
    return locals.filter((_, index) => !desc.has(imageFingerprint(remotes[index])));
  }
  if (locals.length && remotes.length) {
    const kept = [];
    const used = new Set();
    for (let index = 0; index < remotes.length; index += 1) {
      if (desc.has(imageFingerprint(remotes[index]))) continue;
      const local = locals[index];
      if (local && !used.has(local)) {
        kept.push(local);
        used.add(local);
      }
    }
    if (kept.length) return kept;
  }
  const fallback = (product?.images || []).filter((url) => !String(url).includes("/desc/"));
  return fallback.length ? fallback : locals;
}

function looksLikeHtml(value) {
  return /<\/?[a-z][\s\S]*>/i.test(String(value || ""));
}

function looksLikeUrl(value) {
  return /^https?:\/\//i.test(String(value || "").trim());
}

function isCaptchaHtml(html) {
  const text = String(html || "");
  return /punish-component|sufei-punish|Captcha Interception|验证码拦截|_____tmd_____|x5secdata|login\.alibaba\.com\/newlogin/i.test(
    text
  );
}

function decodeHtml(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

export function mediaKeys(product) {
  const supplier = product.supplier_id ? getSupplier(product.supplier_id) : null;
  const supplierKey = safeSegment(
    supplier?.subdomain ||
      product.details?.store?.subdomain ||
      supplier?.name ||
      product.details?.store?.name ||
      product.supplier_id ||
      product.platform,
    "unknown-supplier"
  );
  const productKey = safeSegment(
    product.source_product_id || product.id,
    product.id || "unknown-product"
  );
  return { supplierKey, productKey, relDir: `${supplierKey}/${productKey}` };
}

export function productMediaDir(product) {
  const { relDir } = mediaKeys(product);
  return path.join(MEDIA_DIR, relDir);
}

function publicUrl(relPath) {
  return `/media/${String(relPath).replace(/\\/g, "/").replace(/^\/+/, "")}`;
}

function extFromType(contentType, url) {
  const type = String(contentType || "").toLowerCase();
  if (type.includes("png")) return ".png";
  if (type.includes("webp")) return ".webp";
  if (type.includes("gif")) return ".gif";
  if (type.includes("jpeg") || type.includes("jpg")) return ".jpg";
  const match = String(url || "").match(/\.(jpg|jpeg|png|webp|gif)(?:$|\?)/i);
  if (match) return `.${match[1].toLowerCase().replace("jpeg", "jpg")}`;
  return ".jpg";
}

async function fetchBuffer(url, { timeoutMs = 20000, accept = "*/*" } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": UA,
        Accept: accept,
        Referer: "https://www.alibaba.com/",
      },
    });
    const buf = Buffer.from(await response.arrayBuffer());
    return {
      ok: response.ok,
      status: response.status,
      contentType: response.headers.get("content-type") || "",
      buffer: buf,
      text: buf.toString("utf8"),
      finalUrl: response.url,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url, timeoutMs = 20000) {
  const result = await fetchBuffer(url, {
    timeoutMs,
    accept: "text/html,application/xhtml+xml,application/json,*/*",
  });
  return result;
}

async function downloadImage(url, destBase) {
  const candidates = uniqueUrls([url, stripSizeSuffix(url), originalImageUrl(url)]);
  let lastError = "";
  for (const candidate of candidates) {
    try {
      const result = await fetchBuffer(candidate, { accept: "image/*,*/*" });
      if (!result.ok) {
        lastError = `HTTP ${result.status}`;
        continue;
      }
      if (result.buffer.length < 80 || result.buffer.length > MAX_IMAGE_BYTES) {
        lastError = "invalid image size";
        continue;
      }
      const type = result.contentType.toLowerCase();
      if (type && !type.startsWith("image/") && !/octet-stream/.test(type)) {
        lastError = `not image: ${type}`;
        continue;
      }
      const ext = extFromType(result.contentType, candidate);
      const dest = `${destBase}${ext}`;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, result.buffer);
      return { ok: true, path: dest, source: candidate };
    } catch (err) {
      lastError = err.message || String(err);
    }
  }
  return { ok: false, error: lastError || "download failed" };
}

async function mapLimit(items, limit, worker) {
  const list = [...items];
  const out = new Array(list.length);
  let index = 0;
  async function run() {
    while (index < list.length) {
      const current = index++;
      out[current] = await worker(list[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, run));
  return out;
}

function extractImageUrlsFromHtml(html, base) {
  const urls = [];
  const re =
    /(?:src|data-src|data-lazy-src|data-image|data-lazyload)\s*=\s*(['"])(.*?)\1/gi;
  let match;
  while ((match = re.exec(html))) {
    const raw = decodeHtml(match[2]);
    if (isLocalMediaUrl(raw)) continue;
    urls.push(absUrl(raw, base));
  }
  const found = String(html || "").match(
    /(?:https?:)?\/\/[^"'\\\s>]+\.(?:jpg|jpeg|png|webp|gif)/gi
  );
  for (const item of found || []) {
    if (isLocalMediaUrl(item)) continue;
    urls.push(absUrl(item, base));
  }
  return uniqueUrls(urls);
}

function extractJsonImages(html) {
  const urls = [];
  const patterns = [
    /"original"\s*:\s*"([^"]+)"/gi,
    /"imageUrl"\s*:\s*"([^"]+)"/gi,
    /"mainImage"\s*:\s*"([^"]+)"/gi,
  ];
  for (const re of patterns) {
    let match;
    while ((match = re.exec(html))) urls.push(match[1].replace(/\\\//g, "/"));
  }
  const multi = html.match(/"multiImage"\s*:\s*\[(.*?)\]/i);
  if (multi?.[1]) {
    for (const item of multi[1].match(/"([^"]+)"/g) || []) {
      urls.push(item.slice(1, -1).replace(/\\\//g, "/"));
    }
  }
  return uniqueUrls(urls);
}

function extractDescriptionFromHtml(html) {
  if (!html || isCaptchaHtml(html)) return { html: "", url: "" };

  const iframe =
    html.match(/<iframe[^>]+(?:id|class)=["'][^"']*desc[^"']*["'][^>]+src=["']([^"']+)["']/i) ||
    html.match(/<iframe[^>]+src=["']([^"']*desc[^"']*)["']/i);
  if (iframe?.[1]) {
    return { html: "", url: absUrl(decodeHtml(iframe[1])) };
  }

  const descUrl =
    html.match(/"descriptionUrl"\s*:\s*"([^"]+)"/i) ||
    html.match(/"productDescUrl"\s*:\s*"([^"]+)"/i) ||
    html.match(/"detailUrl"\s*:\s*"([^"]+)"/i);
  if (descUrl?.[1] && /https?:|\/\//.test(descUrl[1])) {
    return { html: "", url: absUrl(descUrl[1].replace(/\\\//g, "/")) };
  }

  const jsonDesc = html.match(/"description"\s*:\s*"((?:\\.|[^"\\]){20,})"/);
  if (jsonDesc?.[1]) {
    try {
      const decoded = JSON.parse(`"${jsonDesc[1]}"`);
      if (looksLikeHtml(decoded) || decoded.length > 40) {
        return { html: decoded, url: looksLikeUrl(decoded) ? decoded : "" };
      }
    } catch {
      // ignore
    }
  }

  const block =
    html.match(
      /<(?:div|section)[^>]*(?:id|class)=["'][^"']*(?:product-description|detail-desc|description-layout|module-detail)[^"']*["'][^>]*>([\s\S]{40,})<\/(?:div|section)>/i
    ) || html.match(/<div[^>]+id=["']detail["'][^>]*>([\s\S]{40,})<\/div>/i);
  if (block?.[1] && (looksLikeHtml(block[1]) || extractImageUrlsFromHtml(block[1]).length)) {
    return { html: block[1], url: "" };
  }

  return { html: "", url: "" };
}

function sanitizeDescriptionHtml(html) {
  let next = String(html || "");
  next = next.replace(/<script[\s\S]*?<\/script>/gi, "");
  next = next.replace(/<style[\s\S]*?<\/style>/gi, "");
  next = next.replace(/<iframe[\s\S]*?<\/iframe>/gi, "");
  next = next.replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, "");
  next = next.replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, "");
  next = next.replace(/javascript:/gi, "");
  return stripSkippedDescriptionModules(next).trim();
}

function supplierDetailRules(product) {
  if (!product?.supplier_id) return parseDetailRules({});
  return parseDetailRules(getSupplier(product.supplier_id)?.detail_rules);
}

function localizeDescriptionHtml(html, media = {}) {
  const source = String(html || "");
  if (!source || /\/media\//.test(source)) return source;
  const mapping = new Map();
  const remotes = Array.isArray(media.descRemoteImages) ? media.descRemoteImages : [];
  const locals = Array.isArray(media.descLocal) ? media.descLocal : [];
  remotes.forEach((url, index) => {
    if (url && locals[index]) {
      mapping.set(url, locals[index]);
      mapping.set(originalImageUrl(url), locals[index]);
    }
  });
  return mapping.size ? rewriteHtmlImages(source, mapping) : source;
}

function unfilteredDescriptionHtml(product, media = {}) {
  if (media.unfilteredDescriptionLocal) return String(media.unfilteredDescriptionLocal);
  const local = String(media.descriptionLocal || product?.description || "");
  if (local && /\/media\//.test(local)) return local;
  const remote = String(media.remoteDescription || "");
  if (remote && looksLikeHtml(remote) && !/\/media\//.test(remote)) {
    return localizeDescriptionHtml(remote, media);
  }
  return local || remote;
}

export function applySupplierDetailRulesToHtml(product, html, media = product?.details?.media || {}) {
  return applyDetailRules(html, supplierDetailRules(product), media);
}

function rewriteHtmlImages(html, mapping) {
  let next = String(html || "");
  const entries = [...mapping.entries()].sort((a, b) => b[0].length - a[0].length);
  for (const [from, to] of entries) {
    if (!from || !to) continue;
    next = next.split(from).join(to);
    const stripped = from.replace(/^https?:/, "");
    if (stripped !== from) next = next.split(stripped).join(to);
  }
  return next;
}

function parseShopListImages(html, productId) {
  const blobs = [...String(html || "").matchAll(/module-data\s*=\s*(['"])([\s\S]*?)\1/gi)];
  for (const blob of blobs) {
    let data;
    try {
      data = JSON.parse(decodeURIComponent(blob[2]));
    } catch {
      continue;
    }
    const found = [];
    const walk = (node) => {
      if (!node) return;
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node !== "object") return;
      if (String(node.id || node.productId || "") === String(productId)) found.push(node);
      Object.values(node).forEach((value) => {
        if (value && typeof value === "object") walk(value);
      });
    };
    walk(data);
    if (!found.length) continue;
    const urls = [];
    for (const item of found[0].imageUrlList || found[0].imageUrls || []) {
      if (typeof item === "string") urls.push(item);
      else urls.push(item?.original || item?.url || item?.imageUrl || "");
    }
    return uniqueUrls(urls);
  }
  return [];
}

async function fetchOfferImages(productId) {
  if (!productId) return [];
  const url = `https://open-s.alibaba.com/openservice/productOfferResultViewService?productId=${encodeURIComponent(
    productId
  )}`;
  try {
    const result = await fetchText(url, 15000);
    if (!result.ok) return [];
    const data = JSON.parse(result.text);
    const offers = data?.data?.offerList || [];
    const hit = offers.find((item) => String(item.id) === String(productId));
    if (!hit?.image) return [];
    return uniqueUrls([
      ...(hit.image.multiImage || []),
      hit.image.mainImage,
      hit.image.productImage,
      hit.image.extendImage,
    ]);
  } catch {
    return [];
  }
}

async function fetchShopListImages(product, productId) {
  const subdomain =
    product.details?.store?.subdomain ||
    (product.supplier_id ? getSupplier(product.supplier_id)?.subdomain : "") ||
    "";
  if (!subdomain || !productId) return [];

  for (let page = 1; page <= 8; page++) {
    const pathName = page <= 1 ? "productlist.html" : `productlist-${page}.html`;
    const url = `https://${subdomain}.m.en.alibaba.com/${pathName}`;
    try {
      const result = await fetchText(url, 20000);
      if (!result.ok || isCaptchaHtml(result.text)) break;
      const images = parseShopListImages(result.text, productId);
      if (images.length) return images;
      if (!/productlist/i.test(result.text) && page > 1) break;
    } catch {
      break;
    }
  }
  return [];
}

async function fetchProductHtml(product) {
  const urls = [];
  if (product.source_url) urls.push(product.source_url);
  if (product.source_product_id) {
    urls.push(`https://www.alibaba.com/product-detail/x_${product.source_product_id}.html`);
    urls.push(`https://www.alibaba.com/product-detail/_${product.source_product_id}.html`);
  }
  for (const url of [...new Set(urls)]) {
    try {
      const result = await fetchText(url, 12000);
      if (
        result.ok &&
        result.text &&
        !isCaptchaHtml(result.text) &&
        (result.text.length > 8000 || /detailData|productHtmlDescription|module_description/.test(result.text))
      ) {
        return result.text;
      }
    } catch {
      // try next
    }
  }
  return "";
}

async function fetchAlibabaDescription(productId) {
  if (!productId) return "";
  const urls = [
    `https://www.alibaba.com/event/app/mainAction/desc.htm?detailId=${encodeURIComponent(productId)}&language=en_US`,
    `https://www.alibaba.com/event/app/mainAction/desc.htm?detailId=${encodeURIComponent(productId)}&language=`,
  ];
  for (const url of urls) {
    try {
      const result = await fetchText(url, 15000);
      if (!result.ok || !result.text) continue;
      const html = parseDescApiText(result.text);
      if (html) return html;
    } catch {
      // try next
    }
  }
  return "";
}

async function resolveDescription(product, pageHtml) {
  const storedRemote = String(product.details?.media?.remoteDescription || "");
  const storedUnfiltered = String(product.details?.media?.unfilteredDescriptionLocal || "");
  const current = String(product.description || "");
  const remoteLooksUsable =
    looksLikeHtml(storedRemote) &&
    /alicdn\.com|aliexpress-media\.com|1688\.com/i.test(storedRemote) &&
    !/\/media\//.test(storedRemote);

  let html = remoteLooksUsable ? storedRemote : "";
  let remote = remoteLooksUsable ? storedRemote : "";

  if (!html && product.platform === "alibaba" && product.source_product_id) {
    const apiHtml = await fetchAlibabaDescription(product.source_product_id);
    if (apiHtml) {
      html = apiHtml;
      remote = apiHtml;
    }
  }

  if (!html && looksLikeHtml(current) && current.length > 20 && !/\/media\//.test(current)) {
    html = current;
    remote = current;
  }

  if (!html && looksLikeHtml(storedUnfiltered) && storedUnfiltered.length > 20) {
    html = storedUnfiltered;
  }

  if (!html && looksLikeHtml(current) && current.length > 20) {
    html = current;
  }

  if (!html && pageHtml) {
    const parsed = parseAlibabaDetailHtml(pageHtml);
    if (parsed.description) {
      html = parsed.description;
      remote = parsed.description;
    }
  }

  if (!html && looksLikeUrl(remote)) {
    try {
      const result = await fetchText(remote, 18000);
      if (result.ok && result.text && !isCaptchaHtml(result.text)) {
        html = result.text;
        remote = html;
      }
    } catch {
      // keep url
    }
  } else if (!html && looksLikeHtml(remote) && remote.length > 20) {
    html = remote;
  } else if (!html && remote && remote.length > 40 && !/^https?:/i.test(remote)) {
    html = `<p>${remote.replace(/</g, "&lt;")}</p>`;
  }

  if (!html && pageHtml) {
    const extracted = extractDescriptionFromHtml(pageHtml);
    if (extracted.url) {
      try {
        const result = await fetchText(extracted.url, 18000);
        if (result.ok && result.text && !isCaptchaHtml(result.text)) html = result.text;
      } catch {
        // ignore
      }
    }
    if (!html && extracted.html) html = extracted.html;
  }

  return {
    html: sanitizeDescriptionHtml(html),
    remote: typeof remote === "string" ? remote : "",
  };
}

function persistProductMedia(product, patch) {
  const details = {
    ...(product.details || {}),
    media: {
      ...(product.details?.media || {}),
      ...patch.media,
    },
  };
  db.prepare(
    `UPDATE products SET description = ?, images_json = ?, details_json = ?, updated_at = ? WHERE id = ?`
  ).run(
    patch.description ?? product.description ?? "",
    JSON.stringify(patch.images || product.images || []),
    JSON.stringify(details),
    nowIso(),
    product.id
  );
}

export function removeProductMedia(product) {
  if (!product) return;
  const dir = productMediaDir(product);
  fs.rmSync(dir, { recursive: true, force: true });
  const current = product.details?.media?.relDir;
  if (current && current !== mediaKeys(product).relDir) {
    fs.rmSync(path.join(MEDIA_DIR, current), { recursive: true, force: true });
  }
}

function rewriteMediaPrefix(value, fromRel, toRel) {
  if (!value) return value;
  const from = `/media/${fromRel}`;
  const to = `/media/${toRel}`;
  if (typeof value === "string") return value.split(from).join(to);
  if (Array.isArray(value)) return value.map((item) => rewriteMediaPrefix(item, fromRel, toRel));
  if (typeof value === "object") {
    const next = {};
    for (const [key, item] of Object.entries(value)) {
      next[key] = rewriteMediaPrefix(item, fromRel, toRel);
    }
    return next;
  }
  return value;
}

export function relocateProductMedia(product) {
  if (!product) return product;
  const next = mediaKeys(product);
  const current = product.details?.media?.relDir;
  if (!current || current === next.relDir) return product;

  const fromDir = path.join(MEDIA_DIR, current);
  const toDir = path.join(MEDIA_DIR, next.relDir);
  if (fs.existsSync(fromDir)) {
    fs.mkdirSync(path.dirname(toDir), { recursive: true });
    if (!fs.existsSync(toDir)) fs.renameSync(fromDir, toDir);
  }

  const images = rewriteMediaPrefix(product.images || [], current, next.relDir);
  const description = rewriteMediaPrefix(product.description || "", current, next.relDir);
  const details = rewriteMediaPrefix(product.details || {}, current, next.relDir);
  details.media = {
    ...(details.media || {}),
    relDir: next.relDir,
  };
  db.prepare(
    `UPDATE products SET description = ?, images_json = ?, details_json = ?, updated_at = ? WHERE id = ?`
  ).run(description, JSON.stringify(images), JSON.stringify(details), nowIso(), product.id);

  const metaPath = path.join(toDir, "meta.json");
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      meta.relDir = next.relDir;
      meta.supplierId = product.supplier_id || meta.supplierId;
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
    } catch {
      // ignore broken meta
    }
  }
  return getProduct(product.id);
}

export async function syncProductMedia(productId, { force = false } = {}) {
  if (pending.has(productId)) return pending.get(productId);
  const job = doSyncProductMedia(productId, { force }).finally(() => pending.delete(productId));
  pending.set(productId, job);
  return job;
}

async function doSyncProductMedia(productId, { force = false } = {}) {
  const product = getProduct(productId);
  if (!product) {
    const err = new Error("product not found");
    err.status = 404;
    throw err;
  }

  const media = product.details?.media || {};
  if (
    !force &&
    media.syncedAt &&
    media.galleryLocal?.length &&
    (media.descriptionLocal || product.description) &&
    !mediaNeedsRepair(media, product.description)
  ) {
    return applySupplierDetailRulesToProduct(product);
  }

  const dir = productMediaDir(product);
  const galleryDir = path.join(dir, "gallery");
  const descDir = path.join(dir, "desc");

  const pageHtml = await fetchProductHtml(product);
  const parsedDetail = pageHtml ? parseAlibabaDetailHtml(pageHtml) : { images: [], descImages: [], description: "" };
  const offerImages = await fetchOfferImages(product.source_product_id);
  const shopImages =
    offerImages.length >= 2 ? [] : await fetchShopListImages(product, product.source_product_id);
  const pageGalleryImages = pageHtml ? extractJsonImages(pageHtml) : [];
  const skuImages = (product.skus || []).map((sku) => sku.image).filter(Boolean);
  const description = await resolveDescription(product, pageHtml);
  let descRemoteImages = uniqueUrls([
    ...(media.descRemoteImages || []),
    ...(parsedDetail.descImages || []),
    ...extractImageUrlsFromHtml(description.html, product.source_url),
    ...extractImageUrlsFromHtml(description.remote, product.source_url),
  ]);
  if (!descRemoteImages.length && /<img/i.test(product.description || description.html || "")) {
    const galleryKeys = new Set(
      uniqueUrls([...(parsedDetail.images || []), ...offerImages, ...shopImages, ...skuImages]).map(
        imageFingerprint
      )
    );
    descRemoteImages = uniqueUrls(media.remoteImages || []).filter(
      (url) => !galleryKeys.has(imageFingerprint(url))
    );
  }
  const galleryRemote = excludeImageUrls(
    uniqueUrls([
      ...(parsedDetail.images || []),
      ...offerImages,
      ...shopImages,
      ...pageGalleryImages,
      ...skuImages,
      ...(media.remoteImages || []),
      ...(product.images || []).filter((url) => !String(url).startsWith("/media/")),
    ]),
    descRemoteImages
  );

  fs.rmSync(galleryDir, { recursive: true, force: true });
  fs.rmSync(descDir, { recursive: true, force: true });
  fs.mkdirSync(galleryDir, { recursive: true });
  fs.mkdirSync(descDir, { recursive: true });

  const galleryLocal = [];
  await mapLimit(galleryRemote.slice(0, 30), 4, async (url, index) => {
    const destBase = path.join(galleryDir, String(index + 1).padStart(2, "0"));
    const saved = await downloadImage(url, destBase);
    if (saved.ok) {
      const rel = path.relative(MEDIA_DIR, saved.path);
      galleryLocal[index] = publicUrl(rel);
    }
  });

  const mapping = new Map();
  const descLocal = [];
  await mapLimit(descRemoteImages.slice(0, 80), 4, async (url, index) => {
    const destBase = path.join(descDir, String(index + 1).padStart(2, "0"));
    const saved = await downloadImage(url, destBase);
    if (!saved.ok) return;
    const rel = path.relative(MEDIA_DIR, saved.path);
    const local = publicUrl(rel);
    descLocal[index] = local;
    mapping.set(url, local);
    mapping.set(originalImageUrl(url), local);
    mapping.set(saved.source, local);
  });

  let descriptionLocal = description.html
    ? rewriteHtmlImages(description.html, mapping)
    : "";
  if (descriptionLocal && /\/desc\//.test(descriptionLocal)) {
    let descIndex = 0;
    descriptionLocal = descriptionLocal.replace(
      /(<img\b[^>]*?\bsrc\s*=\s*)(['"])(.*?)\2/gi,
      (full, prefix, quote, src) => {
        if (!/\/desc\//.test(src)) return full;
        const local = descLocal[descIndex++];
        return local ? `${prefix}${quote}${local}${quote}` : full;
      }
    );
  }
  const unfilteredDescriptionLocal = descriptionLocal;
  descriptionLocal = applyDetailRules(descriptionLocal, supplierDetailRules(product), {
    descRemoteImages,
    descLocal: descLocal.filter(Boolean),
  });
  if (descriptionLocal) {
    fs.writeFileSync(path.join(dir, "description.html"), descriptionLocal, "utf8");
  }

  const keptRemote = [];
  const localImages = [];
  galleryRemote.slice(0, 30).forEach((url, index) => {
    if (!galleryLocal[index]) return;
    keptRemote.push(url);
    localImages.push(galleryLocal[index]);
  });

  const { relDir } = mediaKeys(product);
  fs.writeFileSync(
    path.join(dir, "meta.json"),
    JSON.stringify(
      {
        productId: product.id,
        sourceProductId: product.source_product_id,
        supplierId: product.supplier_id,
        relDir,
        galleryRemote: keptRemote,
        galleryLocal: localImages,
        descRemoteImages,
        descLocal: descLocal.filter(Boolean),
        syncedAt: nowIso(),
      },
      null,
      2
    ),
    "utf8"
  );

  persistProductMedia(product, {
    description: descriptionLocal || description.remote || product.description || "",
    images: localImages.length ? localImages : product.images,
    media: {
      relDir,
      remoteImages: keptRemote,
      galleryLocal: localImages,
      descRemoteImages,
      descLocal: descLocal.filter(Boolean),
      remoteDescription:
        (description.remote && !/\/media\//.test(description.remote) && description.remote) ||
        (product.details?.media?.remoteDescription &&
        !/\/media\//.test(product.details.media.remoteDescription)
          ? product.details.media.remoteDescription
          : "") ||
        "",
      unfilteredDescriptionLocal,
      descriptionLocal,
      syncedAt: nowIso(),
      error: localImages.length ? "" : "未能下载商品图",
    },
  });

  return getProduct(productId);
}

export function queueProductMediaSync(productId, options = {}) {
  if (!productId) return;
  queue.push({ productId, options });
  pumpQueue();
}

async function pumpQueue() {
  if (pumping) return;
  pumping = true;
  while (queue.length) {
    const job = queue.shift();
    try {
      await syncProductMedia(job.productId, job.options);
    } catch {
      // keep going
    }
    await sleep(250);
  }
  pumping = false;
}

export function queueMissingMediaSync({ force = false, limit = 200 } = {}) {
  const rows = db
    .prepare(`SELECT id, description, details_json FROM products ORDER BY updated_at DESC LIMIT ?`)
    .all(limit);
  let queued = 0;
  for (const row of rows) {
    let media = {};
    try {
      media = JSON.parse(row.details_json || "{}")?.media || {};
    } catch {
      media = {};
    }
    const hasDescription = Boolean(media.descriptionLocal || row.description);
    const repair = mediaNeedsRepair(media, row.description);
    if (!force && media.syncedAt && media.galleryLocal?.length && hasDescription && !repair) continue;
    queueProductMediaSync(row.id, { force: force || Boolean(media.syncedAt) || repair });
    queued += 1;
  }
  return { queued };
}

export function applySupplierDetailRulesToProduct(product) {
  if (!product) return product;
  const media = product.details?.media || {};
  const rules = supplierDetailRules(product);
  if (!hasDetailRules(rules) && !media.unfilteredDescriptionLocal) return product;
  const unfiltered = unfilteredDescriptionHtml(product, media);
  const nextHtml = hasDetailRules(rules) ? applyDetailRules(unfiltered, rules, media) : unfiltered;
  const current = String(media.descriptionLocal || product.description || "");
  const sameUnfiltered = String(media.unfilteredDescriptionLocal || "") === String(unfiltered || "");
  if (nextHtml === current && sameUnfiltered) return product;

  const details = {
    ...(product.details || {}),
    media: {
      ...media,
      unfilteredDescriptionLocal: unfiltered,
      descriptionLocal: nextHtml,
    },
  };
  db.prepare(
    `UPDATE products SET description = ?, details_json = ?, updated_at = ? WHERE id = ?`
  ).run(nextHtml, JSON.stringify(details), nowIso(), product.id);

  try {
    const dir = productMediaDir(product);
    if (nextHtml) fs.writeFileSync(path.join(dir, "description.html"), nextHtml, "utf8");
  } catch {
    // keep DB even if the local file cannot be rewritten
  }
  return getProduct(product.id);
}

export function reapplySupplierDetailRules(supplierId) {
  const products = listAllProducts({ supplierId: String(supplierId || "") });
  let updated = 0;
  for (const product of products) {
    const before = product.description || "";
    const next = applySupplierDetailRulesToProduct(product);
    if ((next?.description || "") !== before) updated += 1;
  }
  return { total: products.length, updated };
}

export function reapplyAllSupplierDetailRules() {
  const products = listAllProducts();
  let updated = 0;
  for (const product of products) {
    const before = product.description || "";
    const next = applySupplierDetailRulesToProduct(product);
    if ((next?.description || "") !== before) updated += 1;
  }
  return { total: products.length, updated };
}

export function mediaPublicPayload(product) {
  if (!product) return product;
  const media = product.details?.media || {};
  const localImages = galleryOnlyImages(product);
  const description = applySupplierDetailRulesToHtml(
    product,
    media.unfilteredDescriptionLocal || media.descriptionLocal || product.description || "",
    media
  );
  return {
    ...product,
    images: localImages.length ? localImages : product.images,
    description,
    details: {
      ...(product.details || {}),
      media: {
        ...media,
        relDir: media.relDir || mediaKeys(product).relDir,
      },
    },
  };
}

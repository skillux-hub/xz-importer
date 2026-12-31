const CAPTCHA_RE =
  /punish-component|sufei-punish|Captcha Interception|验证码拦截|_____tmd_____|x5secdata|login\.alibaba\.com\/newlogin/i;

export function isCaptchaHtml(html) {
  return CAPTCHA_RE.test(String(html || ""));
}

export function looksLikeHtml(value) {
  return /<\/?[a-z][\s\S]*>/i.test(String(value || ""));
}

export function looksLikeUrl(value) {
  return /^https?:\/\//i.test(String(value || "").trim());
}

function decodeHtml(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function absUrl(raw, base = "https://www.alibaba.com/") {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    return new URL(value, base).href;
  } catch {
    return "";
  }
}

function originalImageUrl(url) {
  let next = absUrl(url);
  if (!next) return "";
  next = next.replace(/\/@sc\d+\//i, "/@sc04/");
  next = next.replace(/\.(jpg|jpeg|png|webp|gif)_\d+x\d+[^/?#]*\.\1/gi, ".$1");
  next = next.replace(/_\d+x\d+(?:xz)?(?:q\d+)?(?=\.(?:jpg|jpeg|png|webp|gif)(?:$|\?))/i, "");
  return next;
}

export function imageFingerprint(url) {
  const next = originalImageUrl(typeof url === "string" ? url : url?.original || url?.url || url?.imageUrl || "");
  if (!next) return "";
  const kf = next.match(/\/kf\/([^/?#]+)/i);
  if (kf) return kf[1].replace(/\.(?:jpg|jpeg|png|webp|gif).*$/i, "").toLowerCase();
  try {
    const parsed = new URL(next);
    return `${parsed.hostname.replace(/^s\.alicdn\.com$/i, "sc04.alicdn.com")}${parsed.pathname}`.toLowerCase();
  } catch {
    return next.split("?")[0].toLowerCase();
  }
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

export function uniqueImageUrls(list) {
  const seen = new Set();
  const out = [];
  for (const item of list || []) {
    const url = originalImageUrl(typeof item === "string" ? item : item?.original || item?.url || item?.imageUrl || "");
    const key = imageFingerprint(url);
    if (!url || isPlaceholderImage(url) || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(url);
  }
  return out;
}

export function excludeImageUrls(list, blocked) {
  const skip = new Set((blocked || []).map(imageFingerprint).filter(Boolean));
  return uniqueImageUrls(list).filter((url) => !skip.has(imageFingerprint(url)));
}

export function extractAssignedJson(html, markers) {
  const text = String(html || "");
  for (const marker of markers || []) {
    const startName = text.indexOf(marker);
    if (startName < 0) continue;
    const brace = text.indexOf("{", startName);
    if (brace < 0) continue;
    let depth = 0;
    let inStr = false;
    let escaped = false;
    for (let i = brace; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(brace, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

function imageFromMediaItem(item) {
  if (!item) return "";
  if (typeof item === "string") return item;
  const imageUrl = item.imageUrl;
  if (typeof imageUrl === "string") return imageUrl;
  return (
    imageUrl?.big ||
    imageUrl?.normal ||
    imageUrl?.small ||
    item.original ||
    item.url ||
    item.imgUrl ||
    ""
  );
}

function collectStructuredImages(node, bag) {
  if (!node) return;
  if (Array.isArray(node)) {
    node.forEach((item) => collectStructuredImages(item, bag));
    return;
  }
  if (typeof node !== "object") return;
  const type = String(node.type || "");
  if (type === "image" || type === "img") {
    bag.push(node.imageUrl || node.url || node.src || node.link || "");
  }
  if (node.imageUrl || node.url || node.src) {
    const candidate = node.imageUrl || node.url || node.src;
    if (typeof candidate === "string" && /\.(?:jpg|jpeg|png|webp|gif)/i.test(candidate)) {
      bag.push(candidate);
    } else if (candidate && typeof candidate === "object") {
      bag.push(candidate.big || candidate.normal || candidate.url || "");
    }
  }
  Object.values(node).forEach((value) => {
    if (value && typeof value === "object") collectStructuredImages(value, bag);
  });
}

function sectionHtml(section, title) {
  const details = Array.isArray(section?.details) ? section.details : [];
  if (!details.length) return "";
  const parts = [];
  if (title) parts.push(`<h3>${escapeHtml(title)}</h3>`);
  for (const item of details) {
    if (!item || typeof item !== "object") continue;
    const type = String(item.type || "");
    if (type === "text") {
      const text = String(item.text || "").trim();
      if (text) parts.push(`<p>${escapeHtml(text)}</p>`);
    } else if (type === "image" || type === "img") {
      const src = absUrl(item.imageUrl || item.url || item.src || item.link || "");
      if (src) parts.push(`<p><img src="${escapeHtml(src)}" alt="" /></p>`);
    } else if (type === "qa") {
      if (item.question) parts.push(`<h4>${escapeHtml(item.question)}</h4>`);
      if (item.answer) parts.push(`<p>${escapeHtml(item.answer)}</p>`);
    } else if (type === "video") {
      const src = absUrl(item.url || item.videoUrl || "");
      if (src) parts.push(`<p><a href="${escapeHtml(src)}">${escapeHtml(src)}</a></p>`);
    } else {
      const text = String(item.text || item.value || "").trim();
      if (text) parts.push(`<p>${escapeHtml(text)}</p>`);
    }
  }
  return parts.join("");
}

const SKIP_DESC_MODULE_RE =
  /data-module-name\s*=\s*(["'])module_structure_desc(?:ption|ription)_(?:companyInfo|faqInfo)\1/i;

function sliceHtmlElement(html, start) {
  const open = html.slice(start).match(/^<([a-zA-Z0-9:-]+)\b[^>]*\/?>/);
  if (!open) return start;
  if (/\/>$/.test(open[0])) return start + open[0].length;
  const tag = open[1];
  let depth = 1;
  const re = new RegExp(`</?${tag}\\b[^>]*>`, "ig");
  re.lastIndex = start + open[0].length;
  let match;
  while ((match = re.exec(html))) {
    if (match[0][1] === "/") depth -= 1;
    else if (!/\/>$/.test(match[0])) depth += 1;
    if (depth === 0) return match.index + match[0].length;
  }
  return html.length;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripHeadingSections(html, titles) {
  let next = String(html || "");
  for (const title of titles) {
    const re = new RegExp(`<h([1-6])\\b[^>]*>\\s*${escapeRegExp(title)}\\s*</h\\1>`, "i");
    for (let i = 0; i < 20; i += 1) {
      const match = re.exec(next);
      if (!match) break;
      const start = match.index;
      const rest = next.slice(start + match[0].length);
      const nextHeading = rest.search(/<h[1-6]\b/i);
      const end = nextHeading >= 0 ? start + match[0].length + nextHeading : next.length;
      next = `${next.slice(0, start)}${next.slice(end)}`;
    }
  }
  return next;
}

export function stripSkippedDescriptionModules(html) {
  let next = String(html || "");
  if (!next) return "";
  for (let i = 0; i < 80; i += 1) {
    const match = SKIP_DESC_MODULE_RE.exec(next);
    if (!match) break;
    const tagStart = next.lastIndexOf("<", match.index);
    if (tagStart < 0) break;
    const tagEnd = sliceHtmlElement(next, tagStart);
    if (tagEnd <= tagStart) break;
    next = `${next.slice(0, tagStart)}${next.slice(tagEnd)}`;
  }
  return stripHeadingSections(next, [
    "FAQ",
    "FAQs",
    "常见问题",
    "Supplier",
    "About this supplier",
    "关于供应商",
    "关于此供应商",
  ]);
}

function descriptionPrivateData(privateData) {
  if (!privateData || typeof privateData !== "object") return {};
  return {
    productDescription: privateData.productDescription,
    specification: privateData.specification,
    packingLogistics: privateData.packingLogistics,
  };
}

export function structuredDescriptionToHtml(privateData) {
  if (!privateData || typeof privateData !== "object") return "";
  const source = descriptionPrivateData(privateData);
  const chunks = [
    sectionHtml(source.productDescription, ""),
    sectionHtml(source.specification, "Specification"),
    sectionHtml(source.packingLogistics, "Packing"),
  ].filter(Boolean);
  return chunks.join("");
}

function attrList(list) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const name = item?.attrName || item?.name || item?.attributeName || "";
    const value = item?.attrValue || item?.value || item?.attributeValue || "";
    if (name && value) out.push({ name: String(name), value: String(value) });
  }
  return out;
}

export function parseAlibabaDetailHtml(html) {
  const empty = { images: [], descImages: [], description: "", specs: [], title: "", productId: "", store: null };
  if (!html || isCaptchaHtml(html)) return empty;

  const blob =
    extractAssignedJson(html, ["window.detailData", "detailData"]) ||
    extractAssignedJson(html, ["window.__INIT_DATA__", "__INIT_DATA__"]);
  if (!blob) {
    const htmlDesc =
      html.match(/"productHtmlDescription"\s*:\s*"((?:\\.|[^"\\]){20,})"/) ||
      html.match(/"description"\s*:\s*"((?:\\.|[^"\\]){40,})"/);
    let description = "";
    if (htmlDesc?.[1]) {
      try {
        description = JSON.parse(`"${htmlDesc[1]}"`);
      } catch {
        description = "";
      }
    }
    description = stripSkippedDescriptionModules(description);
    const images = uniqueImageUrls(
      [...html.matchAll(/"(?:original|imageUrl|mainImage)"\s*:\s*"([^"]+)"/gi)].map((m) =>
        m[1].replace(/\\\//g, "/")
      )
    );
    return {
      ...empty,
      images: excludeImageUrls(images, extractHtmlImageUrls(description)),
      descImages: extractHtmlImageUrls(description),
      description,
    };
  }

  const globalData = blob.globalData || blob.data?.globalData || blob;
  const product = globalData.product || blob.product || {};
  const nodeMap = blob.nodeMap || blob.data?.nodeMap || {};
  const mediaImages = uniqueImageUrls(
    (product.mediaItems || []).map(imageFromMediaItem).concat(product.images || [])
  );
  const structured = structuredDescriptionToHtml(nodeMap?.module_description?.privateData);
  const htmlDesc = product.productHtmlDescription || product.description || "";
  const description = stripSkippedDescriptionModules(
    looksLikeHtml(htmlDesc) ? htmlDesc : structured || (typeof htmlDesc === "string" ? htmlDesc : "")
  );
  const descImages = [];
  collectStructuredImages(descriptionPrivateData(nodeMap?.module_description?.privateData), descImages);

  const moqRaw =
    product.minOrderQuantity ||
    product.moq ||
    product.minOrder ||
    globalData.tradePrice?.minOrder ||
    nodeMap?.module_price?.privateData?.minOrder ||
    "";

  return {
    productId: String(product.productId || product.id || ""),
    title: String(product.subject || product.title || ""),
    images: excludeImageUrls(mediaImages, [...descImages, ...extractHtmlImageUrls(description)]),
    descImages: uniqueImageUrls([...descImages, ...extractHtmlImageUrls(description)]),
    description,
    specs: attrList(
      nodeMap?.module_3_tab_key_attribute?.privateData?.attributeList ||
        product.productBasicProperties ||
        product.productKeyIndustryProperties
    ),
    store: storeFromSeller(globalData.seller || product.seller || blob.seller),
    moq: parseMoqValue(moqRaw),
    moqText: parseMoqText(moqRaw),
  };
}

function shopSubdomainFromUrl(url) {
  try {
    const host = new URL(absUrl(url)).hostname.toLowerCase();
    const match =
      host.match(/^([a-z0-9-]+)\.m\.(?:en|trustpass)\.alibaba\.com$/) ||
      host.match(/^([a-z0-9-]+)\.(?:en|trustpass)\.alibaba\.com$/) ||
      host.match(/^([a-z0-9-]+)\.alibaba\.com$/);
    if (!match) return "";
    if (["www", "sale", "login", "m", "offer"].includes(match[1])) return "";
    return match[1];
  } catch {
    return "";
  }
}

export function storeFromSeller(seller) {
  if (!seller || typeof seller !== "object") return null;
  const url = absUrl(
    seller.companyUrl ||
      seller.homeUrl ||
      seller.esiteUrl ||
      seller.supplierHomeHref ||
      seller.wapSupplierHomeHref ||
      ""
  );
  const name = String(
    seller.companyName || seller.supplierName || seller.name || seller.company || ""
  ).trim();
  const id = String(
    seller.companyId || seller.supplierId || seller.aliMemberId || seller.id || ""
  ).trim();
  const subdomain = shopSubdomainFromUrl(url);
  if (!name && !id && !url && !subdomain) return null;
  return { name, id, url, subdomain };
}

export function offerStoreFromJson(data, productId) {
  const offers = data?.data?.offerList || data?.offerList || [];
  const hit =
    offers.find((item) => String(item.id) === String(productId)) ||
    (offers.length === 1 ? offers[0] : null);
  return storeFromSeller(hit?.supplier || hit?.company || null);
}

export function parseMoqValue(raw) {
  if (raw == null || raw === "") return null;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "object") {
    return parseMoqValue(
      raw.min ?? raw.value ?? raw.minOrder ?? raw.moq ?? raw.minOrderQuantity ?? raw.beginAmount
    );
  }
  const match = String(raw).replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

export function parseMoqText(raw) {
  if (raw == null || raw === "") return "";
  if (typeof raw === "object") {
    return parseMoqText(
      raw.text ?? raw.minOrder ?? raw.moq ?? raw.value ?? raw.min ?? raw.minOrderQuantity
    );
  }
  return String(raw).replace(/\s+/g, " ").trim();
}

function offerHit(data, productId) {
  const offers = data?.data?.offerList || data?.offerList || [];
  return (
    offers.find((item) => String(item.id) === String(productId)) ||
    (offers.length === 1 ? offers[0] : null)
  );
}

export function offerMoqFromJson(data, productId) {
  const hit = offerHit(data, productId);
  const raw =
    hit?.tradePrice?.minOrder ||
    hit?.minOrder ||
    hit?.moq ||
    hit?.minOrderQuantity ||
    "";
  const moq = parseMoqValue(raw);
  const moqText = parseMoqText(raw);
  if (moq == null && !moqText) return null;
  return { moq, moqText };
}

export function parseMoneyValue(raw) {
  if (raw == null || raw === "") return null;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "object") {
    return parseMoneyValue(raw.price ?? raw.value ?? raw.min ?? raw.amount ?? raw.dollarPrice);
  }
  const match = String(raw).replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

export function parseMoneyRange(raw) {
  if (raw == null || raw === "") return { min: null, max: null };
  if (typeof raw === "number" && Number.isFinite(raw)) return { min: raw, max: raw };
  if (typeof raw === "object") {
    const min = parseMoneyValue(raw.min ?? raw.priceMini ?? raw.from ?? raw.originalPriceFrom);
    const max = parseMoneyValue(raw.max ?? raw.priceMax ?? raw.to ?? raw.originalPriceTo);
    if (min != null || max != null) {
      return { min: min ?? max, max: max ?? min };
    }
    return parseMoneyRange(raw.price ?? raw.value ?? raw.text ?? "");
  }
  const nums = [...String(raw).replace(/,/g, "").matchAll(/(\d+(?:\.\d+)?)/g)]
    .map((match) => Number(match[1]))
    .filter((num) => Number.isFinite(num));
  if (!nums.length) return { min: null, max: null };
  return { min: Math.min(...nums), max: Math.max(...nums) };
}

function normalizePriceTier(row) {
  if (row == null) return null;
  if (typeof row !== "object") {
    const price = parseMoneyValue(row);
    return price == null ? null : { price, min: 1, max: -1 };
  }
  const price = parseMoneyValue(row.price ?? row.unitPrice ?? row.value ?? row.dollarPrice);
  if (price == null) return null;
  const min = Number(
    row.quantityMin ?? row.min ?? row.minQuantity ?? row.beginAmount ?? row.startQuantity ?? 1
  );
  const maxRaw = row.quantityMax ?? row.max ?? row.maxQuantity;
  const max = maxRaw == null || maxRaw === "" ? -1 : Number(maxRaw);
  return {
    price,
    min: Number.isFinite(min) ? min : 1,
    max: Number.isFinite(max) ? max : -1,
  };
}

export function unitPriceFromTiers(tiers, quantity = 1) {
  const rows = (Array.isArray(tiers) ? tiers : []).map(normalizePriceTier).filter(Boolean);
  if (!rows.length) return null;
  const qty = Number(quantity) > 0 ? Number(quantity) : 1;
  const hit = rows.find((tier) => qty >= tier.min && (tier.max < 0 || qty <= tier.max));
  if (hit) return hit.price;
  rows.sort((a, b) => a.min - b.min);
  return rows[0].price;
}

export function offerUnitPriceFromJson(data, productId) {
  const hit = offerHit(data, productId);
  if (!hit) return null;
  const fromTiers = unitPriceFromTiers(
    hit.promotionInfoVO?.quantityPrices || hit.quantityPrices || hit.tradePrice?.quantityPrices || [],
    1
  );
  if (fromTiers != null) return fromTiers;

  const from = parseMoneyValue(hit.promotionInfoVO?.originalPriceFrom);
  const to = parseMoneyValue(hit.promotionInfoVO?.originalPriceTo);
  if (from != null || to != null) return Math.max(from ?? to, to ?? from);

  const range = parseMoneyRange(
    hit.tradePrice?.price ||
      hit.promotionInfoVO?.localOriginalPriceRangeStr ||
      hit.tradePrice?.priceMini
  );
  return range.max;
}

export function offerMinPriceFromJson(data, productId) {
  const hit = offerHit(data, productId);
  if (!hit) return null;
  const tiers =
    hit.promotionInfoVO?.quantityPrices || hit.quantityPrices || hit.tradePrice?.quantityPrices || [];
  const tierPrices = (Array.isArray(tiers) ? tiers : [])
    .map((row) => parseMoneyValue(row?.price ?? row))
    .filter((price) => price != null);
  if (tierPrices.length) return Math.min(...tierPrices);

  const from = parseMoneyValue(hit.promotionInfoVO?.originalPriceFrom);
  const to = parseMoneyValue(hit.promotionInfoVO?.originalPriceTo);
  if (from != null || to != null) return Math.min(from ?? to, to ?? from);

  const range = parseMoneyRange(
    hit.tradePrice?.price ||
      hit.promotionInfoVO?.localOriginalPriceRangeStr ||
      hit.tradePrice?.priceMini
  );
  return range.min;
}

export function parseDescApiText(text) {
  const raw = String(text || "").trim();
  if (!raw || isCaptchaHtml(raw)) return "";
  try {
    const data = JSON.parse(raw);
    const html =
      data?.data?.productHtmlDescription ||
      data?.productHtmlDescription ||
      data?.data?.description ||
      "";
    return typeof html === "string" ? stripSkippedDescriptionModules(html) : "";
  } catch {
    return looksLikeHtml(raw) ? stripSkippedDescriptionModules(raw) : "";
  }
}

export function offerImagesFromJson(data, productId) {
  const offers = data?.data?.offerList || data?.offerList || [];
  const hit =
    offers.find((item) => String(item.id) === String(productId)) ||
    (offers.length === 1 ? offers[0] : null);
  if (!hit?.image) return [];
  return uniqueImageUrls([
    ...(hit.image.multiImage || []),
    hit.image.mainImage,
    hit.image.productImage,
    hit.image.extendImage,
  ]);
}

export function extractHtmlImageUrls(html, base) {
  const urls = [];
  const re = /(?:src|data-src|data-lazy-src|data-image|data-lazyload)\s*=\s*(['"])(.*?)\1/gi;
  let match;
  while ((match = re.exec(String(html || "")))) {
    urls.push(absUrl(decodeHtml(match[2]), base));
  }
  return uniqueImageUrls(urls);
}

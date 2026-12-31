import { imageFingerprint } from "./alibaba-detail.js";

function clean(value) {
  return String(value || "").trim();
}

function uniqueLines(value) {
  const raw = Array.isArray(value)
    ? value
    : String(value || "")
        .split(/\r?\n/)
        .map((line) => line.trim());
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const text = clean(item);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isImageMarker(marker) {
  const text = clean(marker);
  return (
    /^(?:https?:)?\/\//i.test(text) ||
    text.startsWith("/media/") ||
    /\/kf\//i.test(text) ||
    /\.(?:png|jpe?g|webp|gif)(?:$|\?)/i.test(text)
  );
}

function migrateLegacyPatterns(source = {}) {
  const patterns = [];
  for (const url of uniqueLines(source.removeImages || source.remove_images || source.images)) {
    const fingerprint = imageFingerprint(url);
    patterns.push(escapeRegExp(fingerprint || url));
  }
  for (const marker of uniqueLines(source.removeAfter || source.remove_after || source.after)) {
    const key = marker.toLowerCase();
    if (isImageMarker(marker)) {
      const fingerprint = imageFingerprint(marker);
      patterns.push(`${escapeRegExp(fingerprint || marker)}[\\s\\S]*`);
    } else if (/^(faqs?|常见问题)$/i.test(key)) {
      patterns.push("<h3>\\s*(?:FAQ|FAQs|常见问题)\\s*</h3>[\\s\\S]*");
    } else if (/^(about this supplier|关于供应商|关于此供应商)$/i.test(key)) {
      patterns.push(
        "<h3>\\s*(?:About this supplier|Supplier|关于供应商|关于此供应商)\\s*</h3>[\\s\\S]*"
      );
    } else {
      patterns.push(`${escapeRegExp(marker)}[\\s\\S]*`);
    }
  }
  return uniqueLines(patterns);
}

export function parseDetailRules(input) {
  let raw = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input || "{}");
    } catch {
      raw = { patterns: input };
    }
  }
  const source = raw && typeof raw === "object" ? raw : {};
  const patterns = uniqueLines(source.patterns || source.regexes || source.regex);
  return {
    patterns: patterns.length ? patterns : migrateLegacyPatterns(source),
  };
}

export function hasDetailRules(rules) {
  return parseDetailRules(rules).patterns.length > 0;
}

export function compileDetailPattern(pattern) {
  const text = clean(pattern);
  const wrapped = text.match(/^\/([\s\S]+)\/([gimsuy]*)$/);
  if (wrapped) {
    const flags = wrapped[2].includes("g") ? wrapped[2] : `${wrapped[2]}g`;
    return new RegExp(wrapped[1], flags);
  }
  return new RegExp(text, "gi");
}

export function assertDetailRules(input) {
  const parsed = parseDetailRules(input);
  for (const pattern of parsed.patterns) {
    try {
      compileDetailPattern(pattern);
    } catch {
      const err = new Error(`详情去除正则无效：${pattern}`);
      err.status = 400;
      throw err;
    }
  }
  return parsed;
}

function localRemotePairs(media = {}) {
  const locals = Array.isArray(media.descLocal) ? media.descLocal : [];
  const remotes = Array.isArray(media.descRemoteImages) ? media.descRemoteImages : [];
  const pairs = [];
  for (let i = 0; i < Math.max(locals.length, remotes.length); i += 1) {
    if (locals[i] && remotes[i]) pairs.push([String(locals[i]), String(remotes[i])]);
  }
  return pairs;
}

function expandLocalImages(html, media = {}) {
  let next = String(html || "");
  for (const [local, remote] of localRemotePairs(media)) {
    next = next.split(local).join(remote);
  }
  return next;
}

function restoreLocalImages(html, media = {}) {
  let next = String(html || "");
  const pairs = localRemotePairs(media).sort((a, b) => b[1].length - a[1].length);
  for (const [local, remote] of pairs) {
    next = next.split(remote).join(local);
    const stripped = remote.replace(/^https?:/, "");
    if (stripped !== remote) next = next.split(stripped).join(local);
  }
  return next;
}

function cleanupHtml(html) {
  return String(html || "")
    .replace(/<(?:img|p|div|span|a|h[1-6])\b[^>]*$/i, "")
    .replace(/<p>\s*<\/p>/gi, "")
    .replace(/<div>\s*<\/div>/gi, "")
    .replace(/<(p|div)>\s*$/i, "")
    .trim();
}

export function applyDetailRules(html, rules, media = {}) {
  const parsed = parseDetailRules(rules);
  let next = String(html || "");
  if (!next || !parsed.patterns.length) return next;

  next = expandLocalImages(next, media);
  for (const pattern of parsed.patterns) {
    let regex;
    try {
      regex = compileDetailPattern(pattern);
    } catch {
      continue;
    }
    next = next.replace(regex, "");
  }
  next = restoreLocalImages(next, media);
  return cleanupHtml(next);
}

import { applyDetailRules, parseDetailRules } from "../src/detail-rules.js";

const html = [
  `<p>Keep this product text.</p>`,
  `<p><img src="/media/allmatch/1602055855295/desc/01.webp" alt="" /></p>`,
  `<p><img src="/media/allmatch/1602055855295/desc/02.webp" alt="" /></p>`,
  `<h3>FAQ</h3><p>Keep FAQ</p>`,
  `<h3>Supplier</h3><p>Ningbo Allmatch Trading Co., Ltd.</p>`,
  `<p><img src="/media/allmatch/1602055855295/desc/04.webp" alt="" /></p>`,
].join("");

const rules = parseDetailRules({
  patterns: [
    "(?:<(?:p|div)[^>]*>\\s*)?<img\\b[^>]*H9b7cd37d7e244e99b08997d45ae3d5f1r[^>]*>[\\s\\S]*",
    "<h3>\\s*(?:FAQ|FAQs)\\s*</h3>[\\s\\S]*",
    "<h3>\\s*(?:Supplier|About this supplier)\\s*</h3>[\\s\\S]*",
  ],
});

const media = {
  descRemoteImages: [
    "https://sc04.alicdn.com/kf/H9b7cd37d7e244e99b08997d45ae3d5f1r.png",
    "https://sc04.alicdn.com/kf/H072861a83fc8400abfce184fae66e97eD.png",
  ],
  descLocal: [
    "/media/allmatch/1602055855295/desc/01.webp",
    "/media/allmatch/1602055855295/desc/02.webp",
  ],
};

const next = applyDetailRules(html, rules, media);
const migrated = parseDetailRules({
  removeImages: ["https://sc04.alicdn.com/kf/H9b7cd37d7e244e99b08997d45ae3d5f1r.png"],
  removeAfter: ["FAQ"],
});
const truncated = applyDetailRules(
  `<p>Keep this product text.</p><p><img src="https://sc04.alicdn.com/kf/H9b7cd37d7e244e99b08997d45ae3d5f1r.png" alt="" /></p><p>after</p>`,
  parseDetailRules({ patterns: ["H9b7cd37d7e244e99b08997d45ae3d5f1r[\\s\\S]*"] }),
  {}
);
const checks = [
  ["keeps product text", next.includes("Keep this product text.")],
  ["does not leave open paragraph", !/<p>\s*$/i.test(next)],
  ["does not leave broken image tag", !/<img\b/i.test(next) && !next.includes("sc04.alicdn.com/kf/")],
  ["removes FAQ", !next.includes("Keep FAQ") && !next.includes("<h3>FAQ</h3>")],
  ["removes localized banned image", !next.includes("/desc/01.webp")],
  ["cuts from banned image", !next.includes("/desc/02.webp")],
  ["removes supplier heading", !next.includes("<h3>Supplier</h3>")],
  ["removes supplier bio", !next.includes("Ningbo Allmatch")],
  ["removes supplier images", !next.includes("/desc/04.webp")],
  ["migrates legacy rules", migrated.patterns.length === 2],
  ["cleans truncated hash match", !truncated.includes("sc04.alicdn.com/kf/") && !/<img\b/i.test(truncated)],
];

let failed = 0;
for (const [name, ok] of checks) {
  if (!ok) {
    failed += 1;
    console.error(`FAIL ${name}`);
  } else {
    console.log(`OK ${name}`);
  }
}

if (failed) {
  console.error(next);
  console.error(truncated);
  process.exit(1);
}
console.log("all passed");

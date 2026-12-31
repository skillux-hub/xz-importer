import {
  offerImagesFromJson,
  offerMoqFromJson,
  offerUnitPriceFromJson,
  offerMinPriceFromJson,
  offerStoreFromJson,
  parseAlibabaDetailHtml,
  parseDescApiText,
  structuredDescriptionToHtml,
  stripSkippedDescriptionModules,
} from "../shared/alibaba-detail.js";

const html = `<html><script>window.detailData = ${JSON.stringify({
  globalData: {
    product: {
      productId: 1600123456789,
      subject: "Demo Valve",
      mediaItems: [
        { type: "image", imageUrl: { big: "https://s.alicdn.com/@sc04/kf/Hdemo1.jpg_220x220.jpg" } },
        { type: "image", imageUrl: { big: "https://s.alicdn.com/@sc04/kf/Hdemo2.jpg" } },
      ],
      productBasicProperties: [{ attrName: "Material", attrValue: "Plastic" }],
    },
  },
  nodeMap: {
    module_description: {
      privateData: {
        productDescription: {
          details: [
            { type: "text", text: "Fits WPW10341320" },
            { type: "image", imageUrl: "https://s.alicdn.com/@sc04/kf/Hdesc1.jpg" },
          ],
        },
      },
    },
  },
})};</script></html>`;

const parsed = parseAlibabaDetailHtml(html);
if (parsed.productId !== "1600123456789") throw new Error("productId");
if (parsed.images.length !== 2) throw new Error(`images ${parsed.images.length}`);
if (parsed.images.some((url) => /Hdesc1/i.test(url))) throw new Error("gallery mixed description images");
if (!parsed.descImages?.some((url) => /Hdesc1/i.test(url))) throw new Error("desc images missing");
if (!parsed.description.includes("Fits WPW10341320") || !parsed.description.includes("Hdesc1.jpg")) {
  throw new Error("description html missing");
}
if (!parsed.specs.some((s) => s.name === "Material")) throw new Error("specs");

const structured = structuredDescriptionToHtml({
  productDescription: { details: [{ type: "qa", question: "Q1", answer: "A1" }] },
  faqInfo: { details: [{ type: "qa", question: "SkipFaq", answer: "No" }] },
  companyInfo: { details: [{ type: "text", text: "SkipCompany" }] },
});
if (!structured.includes("Q1") || !structured.includes("A1")) throw new Error("qa");
if (structured.includes("SkipFaq") || structured.includes("SkipCompany") || structured.includes("FAQ")) {
  throw new Error("faq/company should be skipped");
}

const stripped = stripSkippedDescriptionModules(
  `<p>Keep me</p><div data-module-name="module_structure_descption_faqInfo"><div>FAQ hide</div></div><div data-module-name="module_structure_descption_companyInfo"><p>Company hide</p></div><p>After keep</p>`
);
if (!stripped.includes("Keep me") || !stripped.includes("After keep")) throw new Error("strip kept product html");
if (stripped.includes("FAQ hide") || stripped.includes("Company hide")) throw new Error("modules not stripped");

const strippedHeadings = stripSkippedDescriptionModules(
  `<p>Keep me</p><h3>FAQ</h3><p>Skip FAQ heading</p><h3>Supplier</h3><p>Skip company heading</p>`
);
if (!strippedHeadings.includes("Keep me")) throw new Error("heading strip lost product html");
if (strippedHeadings.includes("Skip FAQ heading") || strippedHeadings.includes("Skip company heading")) {
  throw new Error("faq/company headings not stripped");
}

const api = parseDescApiText(JSON.stringify({ data: { productHtmlDescription: "<p>Hello desc</p>" } }));
if (api !== "<p>Hello desc</p>") throw new Error("desc api");

const offer = offerImagesFromJson(
  {
    data: {
      offerList: [
        {
          id: "1600123456789",
          image: { multiImage: ["//s.alicdn.com/@sc04/kf/Hoffer.jpg_220x220.jpg"] },
        },
      ],
    },
  },
  "1600123456789"
);
if (!offer[0]?.includes("Hoffer.jpg")) throw new Error("offer images");

const offerStore = offerStoreFromJson(
  {
    data: {
      offerList: [
        {
          id: "1600123456789",
          supplier: {
            supplierName: "Ningbo Allmatch Trading Co., Ltd.",
            supplierId: 292598946,
            supplierHomeHref: "//allmatch.en.alibaba.com/",
          },
        },
      ],
    },
  },
  "1600123456789"
);
if (offerStore?.name !== "Ningbo Allmatch Trading Co., Ltd." || offerStore?.subdomain !== "allmatch") {
  throw new Error(`offer store mismatch: ${JSON.stringify(offerStore)}`);
}

const offerMoq = offerMoqFromJson(
  {
    data: {
      offerList: [
        {
          id: "1600123456789",
          tradePrice: { minOrder: "100 pieces" },
        },
      ],
    },
  },
  "1600123456789"
);
if (offerMoq?.moq !== 100 || offerMoq?.moqText !== "100 pieces") {
  throw new Error(`offer moq mismatch: ${JSON.stringify(offerMoq)}`);
}

const offerUnit = offerUnitPriceFromJson(
  {
    data: {
      offerList: [
        {
          id: "1600123456789",
          tradePrice: { price: "US $16.80-$29.90", priceMini: "US $16.80" },
          promotionInfoVO: {
            originalPriceFrom: "16.8",
            originalPriceTo: "29.9",
            quantityPrices: [
              { price: 29.9, quantityMin: 1, quantityMax: 999 },
              { price: 16.8, quantityMin: 1000, quantityMax: -1 },
            ],
          },
        },
      ],
    },
  },
  "1600123456789"
);
if (offerUnit !== 29.9) throw new Error(`offer unit price mismatch: ${offerUnit}`);

const offerRangeUnit = offerUnitPriceFromJson(
  {
    data: {
      offerList: [
        {
          id: "1600123456789",
          tradePrice: { price: "US $3.00-$9.00", priceMini: "US $3.00" },
          promotionInfoVO: {
            originalPriceFrom: "3.0",
            originalPriceTo: "9.0",
            quantityPrices: [],
          },
        },
      ],
    },
  },
  "1600123456789"
);
if (offerRangeUnit !== 9) throw new Error(`offer range unit price mismatch: ${offerRangeUnit}`);

const offerMin = offerMinPriceFromJson(
  {
    data: {
      offerList: [
        {
          id: "1600123456789",
          tradePrice: { price: "US $16.80-$29.90", priceMini: "US $16.80" },
          promotionInfoVO: {
            originalPriceFrom: "16.8",
            originalPriceTo: "29.9",
            quantityPrices: [
              { price: 29.9, quantityMin: 1, quantityMax: 999 },
              { price: 16.8, quantityMin: 1000, quantityMax: -1 },
            ],
          },
        },
      ],
    },
  },
  "1600123456789"
);
if (offerMin !== 16.8) throw new Error(`offer min price mismatch: ${offerMin}`);

const captcha = parseAlibabaDetailHtml("<punish-component></punish-component>");
if (captcha.images.length || captcha.description) throw new Error("captcha should be empty");

console.log("alibaba-detail tests passed");

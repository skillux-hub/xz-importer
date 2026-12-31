import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(__dirname, "..", "shared", "alibaba-shop.js"), "utf8");
const context = { console, URL, decodeURIComponent, JSON, Blob: class {}, document: {} };
context.globalThis = context;
vm.createContext(context);
vm.runInContext(source, context);

const Shop = context.MallSyncAlibabaShop;
const shopUrl =
  "https://allmatch.m.en.alibaba.com/productlist.html?spm=a2700.shop_pl.88.11.5b2c2dde11d5wC";

const shop = Shop.detectShop(shopUrl);
if (!shop || shop.subdomain !== "allmatch") {
  throw new Error(`detectShop failed: ${JSON.stringify(shop)}`);
}
if (!Shop.isShopListPage(shopUrl)) {
  throw new Error("product list page should be detected");
}
if (Shop.detectShop("https://www.alibaba.com/product-detail/x_1.html")) {
  throw new Error("www.alibaba.com should not be treated as a shop");
}

const payload = encodeURIComponent(
  JSON.stringify({
    gdc: { companyId: "998877" },
    mds: {
      moduleData: {
        data: {
          companyName: "Ningbo Allmatch Trading Co., Ltd.",
          productList: [
            {
              id: 1600123456789,
              subject: "New WPW10341320 W10341320 Refrigerator Water Inlet Valve",
              url: "//www.alibaba.com/product-detail/New-WPW10341320_1600123456789.html",
              fobPriceWithoutUnit: "$1-10",
              currencyType: "USD",
              moq: "200 pieces",
              fobUnit: "pieces",
              imageUrlList: [{ original: "https://sc04.alicdn.com/kf/demo.jpg" }],
            },
          ],
          pageNavView: { totalLines: 32, pageLines: 16, currentPage: 1 },
        },
      },
    },
  })
);

const html = `<!DOCTYPE html><html><head><title>All products - Ningbo Allmatch Trading Co., Ltd.</title></head>
<body><div module-name="icbu-pc-productListPc" module-data='${payload}'></div></body></html>`;

const parsed = Shop.parseShopHtml(html, shopUrl);
if (!parsed.ok || parsed.products.length !== 1) {
  throw new Error(`parseShopHtml failed: ${JSON.stringify(parsed)}`);
}
if (parsed.supplier.name !== "Ningbo Allmatch Trading Co., Ltd.") {
  throw new Error(`supplier name mismatch: ${parsed.supplier.name}`);
}
if (parsed.products[0].productId !== "1600123456789") {
  throw new Error("product id mismatch");
}
if (parsed.pagination.totalPages !== 2) {
  throw new Error(`pagination mismatch: ${JSON.stringify(parsed.pagination)}`);
}

const page2 = Shop.buildListPageUrl(2, shopUrl);
if (!page2.includes("/productlist-2.html")) {
  throw new Error(`page url mismatch: ${page2}`);
}

const csv = Shop.productsToCsv(parsed.products, parsed.supplier);
if (!csv.includes("Refrigerator Water Inlet Valve") || !csv.includes("allmatch")) {
  throw new Error("csv content mismatch");
}

const captcha = Shop.parseShopHtml(
  "<html><title>验证码拦截</title><punish-component></punish-component></html>",
  shopUrl
);
if (!captcha.captcha) throw new Error("captcha page should be detected");

console.log("alibaba-shop tests passed");

import { getSettings } from "./db.js";

export function resolvePricingBase(product, overrideSettings = null) {
  const settings = overrideSettings || getSettings();
  if (settings.priceBasis === "min") {
    const minPrice = product?.details?.minPrice ?? product?.minPrice ?? product?.min_price;
    if (minPrice != null && Number.isFinite(Number(minPrice))) return Number(minPrice);
  }
  const unitPrice = product?.source_price ?? product?.price;
  return unitPrice == null || unitPrice === "" ? null : Number(unitPrice);
}

export function calcSellPrice(sourcePrice, overrideSettings = null) {
  const settings = overrideSettings || getSettings();
  if (sourcePrice == null || Number.isNaN(Number(sourcePrice))) return null;

  let price = Number(sourcePrice);
  price += Number(settings.fixedMarkup) || 0;
  price *= 1 + (Number(settings.markupPercent) || 0) / 100;

  if (settings.shippingMode === "add_to_price") {
    price += Number(settings.shippingFee) || 0;
  }

  price = applyRound(price, settings.roundMode);

  const min = Number(settings.minSellPrice) || 0;
  if (min > 0 && price < min) price = min;

  return Number(price.toFixed(2));
}

export function applyRound(price, mode) {
  const n = Number(price);
  if (!Number.isFinite(n)) return n;
  switch (mode) {
    case "integer":
      return Math.ceil(n);
    case ".99":
      return Math.floor(n) + 0.99;
    case ".95":
      return Math.floor(n) + 0.95;
    default:
      return n;
  }
}

export function effectiveShipping(settings = null) {
  const s = settings || getSettings();
  if (s.shippingMode === "ignore") return 0;
  return Number(s.shippingFee) || 0;
}

export function effectiveStock(rawStock, settings = null) {
  const s = settings || getSettings();
  const stock = Math.max(0, Number(rawStock) || 0);
  const buffer = Math.max(0, Number(s.stockBuffer) || 0);
  return Math.max(0, stock - buffer);
}

export function buildPricedProduct(product, settings = null) {
  const s = settings || getSettings();
  const sellPrice = calcSellPrice(resolvePricingBase(product, s), s);
  const shipping =
    s.shippingMode === "separate" ? effectiveShipping(s) : 0;
  const stock = effectiveStock(product.stock, s);

  return {
    ...product,
    sell_price: sellPrice,
    shipping_fee: shipping,
    stock,
    pricing: {
      markupPercent: s.markupPercent,
      fixedMarkup: s.fixedMarkup,
      shippingFee: s.shippingFee,
      shippingMode: s.shippingMode,
      roundMode: s.roundMode,
      minSellPrice: s.minSellPrice,
      priceBasis: s.priceBasis,
    },
  };
}

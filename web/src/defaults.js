export const DEFAULT_SETTINGS = {
  // 定价规则
  markupPercent: 30,
  fixedMarkup: 0,
  shippingFee: 0,
  shippingMode: "add_to_price", // add_to_price | separate | ignore
  roundMode: "none", // none | integer | .99 | .95
  minSellPrice: 0,
  priceBasis: "unit", // unit | min
  currencyTarget: "",

  // 库存规则
  stockBuffer: 0,
  outOfStockAction: "zero_stock", // zero_stock | pause | draft
  lowStockThreshold: 5,

  // 定期同步（小时）
  priceSyncHours: 12,
  stockSyncHours: 6,
  autoRefreshEnabled: true,
  autoPushMallOnChange: false,

  // 商城对接
  mallApiBaseUrl: "",
  mallApiKey: "",
  mallSyncPath: "/api/products/import",
  mallUpdatePath: "/api/products/update",
  defaultCollectStatus: "ready",

  // 本地服务
  apiKey: "",
};

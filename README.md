# MallSync：采集入库 → 规则算价 → 同步价格库存 → 推商城

项目拆为两个目录：

| 目录 | 说明 |
|------|------|
| `plugin/` | Chrome 扩展（采集 1688 / Alibaba / AliExpress） |
| `web/` | 本地商品库 + 网页后台（SQLite、规则、价库同步、推商城） |

## 架构

```
平台商品页 ──plugin/──▶ web API (/api/collect)
                         │
                         ├─ SQLite 存商品 + 原链接 + SKU
                         ├─ 同步规则（加价/运费/库存缓冲）
                         ├─ 定时刷新价格 & 库存
                         └─ 推送到商城 API
```

## 快速开始

### 1. 启动网页后台

```bash
cd web
npm install
npm start
```

打开 [http://localhost:8787](http://localhost:8787)

### 2. 加载 Chrome 插件

1. `chrome://extensions/` → 开发者模式
2. 「加载已解压的扩展程序」→ 选择 **`plugin/`** 目录
3. 扩展选项确认本地库地址 `http://localhost:8787`，路径 `/api/collect`

### 3. 日常流程

1. 在列表/详情页点 **采集入库**（Choice 列表商品不显示按钮）。已采集的商品再点采集按钮会提示「已采集」
2. 打开 Alibaba 供应商店铺商品列表（如 `*.en.alibaba.com/productlist.html`），用页面右下角 **供应商导出** 下载全部商品 CSV/JSON，并默认全部采集入库。采集时会补全全部商品图和详情描述，并跳过 `module_structure_descption_companyInfo`、`module_structure_descption_faqInfo` 模块，下载到 `web/data/media/{供应商}/{产品}/`
3. 后台「供应商」可添加/编辑供应商，并配置详情去除正则（匹配到的详情内容会被去掉）。采集商品时会自动识别对应供应商，没有则新增，并更新该供应商的商品数量。同步规则配置加价、运费、刷新周期；商品库可按供应商筛选并导出 CSV
4. 总览页可「立即刷新到期项」或等待定时任务
5. 确认后推送到商城

## 目录结构

```
chrome/
  plugin/                 Chrome 扩展
    manifest.json
    content/              列表/详情采集按钮
    background/           扩展 → 本地库
    popup/ options/
  web/                    本地库 + 网页后台
    src/db.js             SQLite
    src/pricing.js        定价规则
    src/collect.js        入库
    src/mall-sync.js      推商城
    src/jobs/refresh.js   价格库存刷新
    public/               管理后台前端
    data/mallsync.db      数据库文件
    data/media/           按 供应商/产品 保存的商品图、详情 HTML 和描述图
  README.md
```

## 价格/库存同步说明（重点）

- 按 `priceSyncHours` / `stockSyncHours` 标记到期商品
- 调度器每 10 分钟拉取原链接，尽力解析价格与库存
- 反爬较强时服务端抓取可能失败，可在后台点刷新
- 支持库存缓冲；售罄可置 0 / 暂停 / 改草稿

## 注意

- 请遵守各平台服务条款与当地法律
- 数据库：`web/data/mallsync.db`

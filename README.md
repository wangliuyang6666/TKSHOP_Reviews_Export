# TikTok Shop Reviews Exporter

从 TikTok Shop 美国站采集一个商品的买家评论，在 Chrome 侧栏按星级和图片筛选，可反复下载通用分析、Okendo 或 Judge.me CSV。支持 Chrome 120 及更新版本。

## 从采集到导出

1. 将内部安装包解压到固定文件夹。在 Chrome 打开 `chrome://extensions`，启用「开发者模式」，点击「加载已解压的扩展程序」，选择含 `manifest.json` 的文件夹。升级已有扩展时，将新版文件解压到原来加载的目录，再点击原扩展的「重新加载」，即可沿用先前的商品映射和采集断点。
2. 用买家账号打开 TikTok Shop 美国站商品页，点击扩展图标，核对来源商品并点「开始采集」。可以关闭侧栏继续采集。遇到登录或拼图验证，在商品页手动完成后点「继续采集」。关闭浏览器后可在同一商品页恢复，侧栏会说明是否需要重新核对页码。
3. 全部页码核对完成后，选择 CSV 格式。选择 Okendo 或 Judge.me 时，粘贴 Shopify 后台单个商品的链接，核对店铺名和商品 ID。通用分析可以直接下载。
4. 星级默认「不限」，可以多选。例如勾选 1 星、2 星和「仅带买家图片的评论」，会匹配这两个星级中有买家图片的记录。侧栏显示预计条数、筛选排除数和格式跳过原因。预检完成后，下载结果会列出 CSV 实际写入的评论数、图片链接数和跳过条数。
5. 同一批评论可以反复换格式和筛选条件下载。切换标签页、取消下载或重启浏览器后都可以返回当前批次。采集另一个商品时，点击「开始采集当前商品并替换本批」即可替换。点击「清除本批数据」可停止当前操作，清空扩展 IndexedDB 中的评论和断点。

## 三种 CSV

| 格式 | 评论与字段 | 图片 |
| --- | --- | --- |
| 通用分析 | 每条采集记录一行，包含商品名称、TikTok 商品 ID、评论 ID、用户名、评论时间、星级、评论内容、商品规格、国家或地区、图片数量、图片链接。包括纯评分、只有图片和部分字段缺失的评论。 | 保留全部原始买家图链接，同一单元格内每行一个。 |
| Okendo | 昵称、日期、正文和 1–5 星评分齐全时导出。保留 17 个基础列，写入 `status=pending`、`isApproved=false`、`isVerifiedBuyer=false`，有明确激励标记时附加 `isIncentivized`。 | 匿名预检原图，JPEG、PNG、HEIC 使用可读原链，WebP 转成 JPEG。 |
| Judge.me | 使用官方模板列，写入 Shopify `product_id` 和 `curated=not-yet`。正文须为 1–5,000 个字符，星级须为 1–5。日期按 `DD/MM/YYYY` 写入，缺失的可选字段留空。 | 按原顺序取最多 5 张可读 JPEG 或 PNG，WebP、HEIC 尝试转为 JPEG，多图用逗号分隔。 |

通用 CSV 使用 UTF-8 BOM。来源有时间戳时写入 ISO 格式 UTC 时间，只有日期时保留日期，缺失值留空。使用 Excel 的「从文本/CSV」导入时，请将两个 ID 列指定为文本，以保留长编号的全部数字。可能被表格当成公式的用户文本会加上单引号前缀。

App 格式只预检本次匹配评论的买家图片。需要转为 JPEG 的原图会通过 wsrv.nl 转换，并验证返回的图片。普通导出遇到失败可重试，或选择「该条仅导正文」。选择「仅带买家图片的评论」后，部分图片失败就保留可用图，全部失败就跳过该条。原始链接的可用时间由来源站决定。[图片转换说明](https://wsrv.nl/docs/format)

### 上传到评论 App

- **Okendo** 在 Settings → Import/Export 手动上传，下载报告核对 `okendoReviewImportStatus`、商品和照片。不同 TikTok 评论 ID 可能对应完全相同的公开字段，Okendo 可能将其标记为重复行。[Okendo 导入页](https://platform.okendo.io/app/settings/import_export) · [官方字段与报告说明](https://support.okendo.io/en/articles/2057320-importing-reviews-using-the-okendo-import-template)
- **Judge.me** 在设置 → 导入评论 → 从应用导入 → Judge.me 格式上传。[Judge.me 官方字段说明](https://judge.me/help/en/articles/8415368-importing-reviews-using-judge-me-template) · [官方 CSV 样例](https://judge.me/pages/direct_import_sample.csv)

**先审核再发布。** 选择 Judge.me CSV 并填入目标商品后，点击侧栏的「打开目标店铺的审核设置」。在 Judge.me 的「发布与审核 → 自动发布条件」选择「手动审核所有新收到的评论」，保存弹窗并保存设置页。回到评论列表确认「自动发布：关闭」。这是店铺级设置。CSV 保留 `curated=not-yet`，导入后在后台显示「已隐藏」，可在核对正文和图片后手动发布。开启自动发布时，这个字段会沿用店铺的发布条件，单独增加 `status=Pending` 也无法覆盖。[Judge.me 审核状态说明](https://judge.me/help/en/articles/8368681-publishing-and-hiding-reviews)

**Judge.me 的买家附图**在评论创建后由后台另行抓取。插件会检查后台大图重新编码后的链接。需要简化 TikTok 图片地址时，只有去掉参数后仍能读到完全相同的图片字节，才会使用简化地址生成 JPEG 链接。大图校验失败时，可以重试、仅导正文，或在仅带图模式下跳过。导入日志显示成功时，图片可能仍在排队。客服建议保留一条已隐藏的带图样本至少 15 分钟，再打开评论逐张核对。届时附图仍为 0，可以凭导入日志中的文件名和时间请支持查询抓取结果。

2026-12-01 的实店验收中，开启自动发布时，两次单条导入都直接发布。改为手动审核后，修正版正确关联目标商品，五星评论正文一致，后台显示「已隐藏」。约三分半钟后在评论中打开了 1 张 300 × 300 的买家照片，JPEG 的 9,200 个字节与导出前逐字节一致。保留满 15 分钟后再次打开大图，随后撤销测试批次，确认评论列表恢复为 0。

## 开发与验收

开发使用 Node.js 24、npm、TypeScript 和 Vite。运行以下命令构建可直接加载的 `dist/`，生成的内部 ZIP 在 `release/`。

```sh
npm ci
npm run typecheck
npm test
npm run package
```

设置 `CHROME_BIN` 为 Chrome for Testing 可执行文件的绝对路径后，运行 `npm run test:browser`。测试会创建临时浏览器配置，使用合成商品、评论和图片，用 92 条数据核对三种 CSV、星级与带图筛选、图片失败、连续下载、取消下载、批次替换以及验证和分页断点恢复。

| 需要维护的部分 | 主要文件 |
| --- | --- |
| 商品页控件、普通页面请求及响应结构 | `src/page.ts`、`src/capture.ts`、`src/source.ts` |
| 任务、断点、下载生命周期 | `src/worker.ts`、`src/storage.ts`、`src/offscreen.ts` |
| 评论模型与采集完整性 | `src/core.ts` |
| 格式注册、筛选、图片预检与 CSV | `src/formats.ts`、`src/export.ts`、`src/media.ts` |
| 侧栏 | `panel.html`、`src/panel.ts`、`src/panel.css` |

开发机可用 Google 官方 `chrome-extensions`、`modern-web-guidance` Skills 和 Chrome DevTools MCP 的 `--categoryExtensions` 在 Chrome 中加载、重载并测试扩展。`--autoConnect` 用于开发机经授权的已登录会话。真实 CSV、浏览器网络记录和发行包均已加入 Git 忽略规则。 [Google 开发指南](https://developer.chrome.com/docs/extensions/ai/build-with-ai) · [扩展调试指南](https://developer.chrome.com/docs/devtools/agents/extensions)

接入其他评论 App 时，在 `src/formats.ts` 注册格式名称、目标商品要求、行资格、图片规则及列映射，并用官方模板添加测试。发布验收使用测试商品导入一条带图评论，核对导入日志、实际商品、审核状态和照片后再决定批量导入。

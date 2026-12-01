# TikTok Shop Reviews Exporter

内部 Chrome 侧栏扩展，将 TikTok Shop 美国站商品的买家评论整理为 Okendo 导入 CSV。

## 运营使用

1. 将内部安装包解压到固定文件夹。在 Chrome 打开 `chrome://extensions`，启用「开发者模式」，点击「加载已解压的扩展程序」，选择含 `manifest.json` 的文件夹。可在工具栏固定「TikTok Shop Reviews Exporter」。
2. 用已登录买家账号的 Chrome 打开 TikTok Shop 美国站商品页，点击扩展图标。粘贴对应商品的 Shopify 后台链接，核对来源商品、目标店铺和两个商品 ID，再点「开始采集」。
3. 侧栏会显示已保存页数和评论数。遇到登录或拼图验证，在商品页手动完成，然后点「继续采集」。页面跳转后，扩展会用分页控件定位到断点，核对该页评论 ID 后继续。只有评论发生移动、总数改变或存在分页缺口才会重新核对全量数据，原因会出现在侧栏。
4. 全部页码和总数核对完毕后，点击「导出 Okendo CSV」。有图片失败时可重试，或对指定评论勾选「该条仅导正文」。当天导入可降低图片链接过期的影响。下载完成提示包含实际写入的评论数和图片数。
5. 在 Okendo 的 **Settings → Import/Export** 手动上传 CSV。导入后下载报告，逐行查看 `okendoReviewImportStatus`，并在审核队列确认目标商品、待审核状态和照片。 [Okendo 导入页](https://platform.okendo.io/app/settings/import_export) · [官方字段与报告说明](https://support.okendo.io/en/articles/2057320-importing-reviews-using-the-okendo-import-template)

每次处理一个商品。关闭侧栏可以继续采集，关闭商品页或浏览器后可在相同商品页恢复。下载成功或确认放弃会清除本机临时记录，取消下载会保留任务。新任务会重新导出该商品当次可访问的全部合格评论。

## 文件与媒体

CSV 使用 UTF-8，保留 Okendo 官方模板的 17 个基础列，并追加官方字段 `status`。1–5 星的每一行都写入 `pending`，`isApproved` 和 `isVerifiedBuyer` 均为 `false`。有明确激励标记的合格评论时，再追加 `isIncentivized`。Shopify 后台链接提供 `productId`。昵称、正文、日期与星级齐全的评论可以导出，仅评分和其他缺字段记录分别计数。首版的 `videoUrls` 留空。 [官方模板](https://cdn-static.okendo.io/templates/Okendo_Import_Template_v1.csv) · [审核状态字段](https://support.okendo.io/en/articles/2057320-importing-reviews-using-the-okendo-import-template)

TikTok 上不同的评论 ID 有时会导出完全相同的公开字段。Okendo 会拒绝重复行，具体原因及已存在的评论 ID 可在导入报告里核对。

扩展只读取所属评论的买家图片。JPEG、PNG、HEIC 使用可匿名读取的原链。WebP 的原图 URL 会提交给 wsrv.nl 转为 JPEG，导出前检查服务实际返回的图片。评论与断点保存在扩展自己的 IndexedDB 中。运营电脑只需要 Chrome 120 或更新版本。 [图片转换格式](https://wsrv.nl/docs/format)

## 开发与验收

开发使用 Node.js 24、npm、TypeScript 和 Vite。运行以下命令构建可直接加载的 `dist/`，生成的内部 ZIP 在 `release/`。

```sh
npm ci
npm run typecheck
npm test
npm run package
```

设置 `CHROME_BIN` 为 Chrome for Testing 可执行文件的绝对路径后，运行 `npm run test:browser`。测试会创建临时浏览器配置，使用合成商品、评论和图片，覆盖验证、页码停滞、关闭浏览器再恢复、仅导指定行正文、取消下载和连续两次导出。

| 需要维护的部分 | 主要文件 |
| --- | --- |
| 商品页控件、普通页面请求及响应结构 | `src/page.ts`、`src/capture.ts`、`src/source.ts` |
| 任务、断点、下载生命周期 | `src/worker.ts`、`src/storage.ts`、`src/offscreen.ts` |
| 字段、完整性、图片预检与 CSV | `src/core.ts`、`src/media.ts` |
| 侧栏 | `panel.html`、`src/panel.ts`、`src/panel.css` |

开发机可用 Google 官方 `chrome-extensions`、`modern-web-guidance` Skills 和 Chrome DevTools MCP 的 `--categoryExtensions` 在 Chrome 中加载、重载并测试扩展。`--autoConnect` 用于开发机经授权的已登录会话。真实 CSV、浏览器网络记录和发行包均已加入 Git 忽略规则。 [Google 开发指南](https://developer.chrome.com/docs/extensions/ai/build-with-ai) · [扩展调试指南](https://developer.chrome.com/docs/devtools/agents/extensions)

正式发布前，运营试导当次构建生成的 CSV，核对报告、商品、审核状态和实际媒体。通过后为对应提交打版本标签，再从该提交构建内部安装包。

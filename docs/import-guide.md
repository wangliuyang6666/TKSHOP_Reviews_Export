# 导入到评论 App

**先审核，再发布。** 两种格式导出的评论都处于待审核状态。请在评论 App 里核对正文和图片后再发布，并确认你有权使用这些评论（见 README 的免责声明）。

建议第一次先用一条带图评论试导，核对导入日志、关联的商品、审核状态和图片，没有问题再批量导入。

## Okendo

1. 在侧栏选择 Okendo 格式，粘贴 Shopify 后台中目标商品的链接，核对店铺名和商品 ID 后导出。
2. 在 Okendo 的 Settings → Import/Export 手动上传 CSV。
3. 下载导入报告，核对 `okendoReviewImportStatus`、商品和图片。

不同的 TikTok 评论可能有完全相同的公开字段，Okendo 可能把它们标记为重复行。

参考：[Okendo 导入页](https://platform.okendo.io/app/settings/import_export) · [官方字段与报告说明](https://support.okendo.io/en/articles/2057320-importing-reviews-using-the-okendo-import-template)

## Judge.me

### 导入前：开启手动审核

Judge.me 的自动发布是店铺级设置，开启时符合条件的评论会在导入后直接发布，CSV 里的字段无法覆盖它。

1. 在侧栏选择 Judge.me 格式并填入目标商品后，点击「打开目标店铺的审核设置」。
2. 在「发布与审核 → 自动发布条件」选择「手动审核所有新收到的评论」。
3. 保存弹窗，再保存设置页。回到评论列表确认显示「自动发布：关闭」。

### 导入

1. 在 Judge.me 的 设置 → 导入评论 → 从应用导入 → Judge.me 格式 上传 CSV。
2. CSV 写入 `curated=not-yet`，导入后评论显示为「已隐藏」，核对后手动发布。

### 买家图片

Judge.me 在评论创建后由后台另行抓取图片：

- 导入日志显示成功时，图片可能仍在排队。建议保留一条已隐藏的带图评论至少 15 分钟，再逐张核对。
- 届时图片仍为 0 张，可以凭导入日志里的文件名和时间联系 Judge.me 支持查询抓取结果。
- 扩展在导出前会检查 Judge.me 重新编码后的图片链接是否仍指向同一张图片。检查失败时可以重试、仅导正文，或在仅带图模式下跳过。

参考：[官方字段说明](https://judge.me/help/en/articles/8415368-importing-reviews-using-judge-me-template) · [官方 CSV 样例](https://judge.me/pages/direct_import_sample.csv) · [审核状态说明](https://judge.me/help/en/articles/8368681-publishing-and-hiding-reviews)

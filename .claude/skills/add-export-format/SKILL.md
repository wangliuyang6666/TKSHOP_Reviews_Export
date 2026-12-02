---
name: add-export-format
description: 为扩展新增一种评论 App 的 CSV 导出格式。在用户要求支持新的评论应用或新的 CSV 模板时使用。
---

# 新增导出格式

所有格式都注册在 `src/formats.ts` 的 `formats` 对象里，侧栏的格式选项、筛选预览和导出流程都从这里读取。

## 步骤

1. **拿到官方模板。** 找到目标 App 的官方导入说明和 CSV 样例，记下列名、必填项、日期格式、图片列的分隔符和数量上限、审核状态字段。把链接写进 PR 描述。没有官方依据的字段不要猜。
2. **写适配器。** 在 `src/formats.ts` 里参照 `okendo` 或 `judgeme` 新增一个 `ExportAdapter`：
   - `label`：消息键，例如 `format.<名字>.label`。
   - `needsTarget`：导入时是否需要 Shopify 商品 ID。
   - `media`：图片规则（最多几张、哪些格式可以直接用原链接）。不需要图片预检时为 `null`。
   - `skipReason`：返回跳过代码（`noBody`、`bodyTooLong`、`invalidRating`、`missing:<字段>`），不要返回文字。需要新的原因时，在 `src/i18n/describe.ts` 的 `skipKeys` 和两份消息目录里各加一项。
   - `headers` 和 `cells`：按官方模板的列顺序输出。
   - `importNote`、`settingsUrl`：导入前用户必须知道的事（例如先开启手动审核）和对应的设置页。
3. **加文案。** 在 `src/i18n/locales/zh-CN.ts` 和 `en.ts` 里加上 `label` 等键。
4. **写测试。** 在 `tests/exports.test.ts` 里用 `tests/fixtures.ts` 的合成评论断言：列名与官方模板一致、行数、必填项缺失时的跳过原因、图片规则。在 `tests/browser.mjs` 的逐语言检查里补上新格式的标签。
5. **默认先审核。** 新格式应让导入的评论处于待审核或隐藏状态，由店主在目标 App 里确认后再发布。
6. **更新文档。** `docs/csv-formats.md`、`docs/import-guide.md`、`README.md` 和 `README.en.md` 的格式表，以及 `CHANGELOG.md`。
7. **验证。** `npm run verify` 和 `npm run verify:browser`。

## 不要做

- 不要为了新格式增加主机权限或第三方服务。确实需要时先停下来和维护者确认。
- 不要用真实评论做样例。

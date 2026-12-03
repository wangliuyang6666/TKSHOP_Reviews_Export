# 给 AI agent 和贡献者的工作说明

这个仓库是一个 Chrome 扩展：在 TikTok Shop 美国站商品页采集买家评论，在侧栏筛选后导出 CSV（通用分析、Okendo、Judge.me）。它以"加载已解压的扩展程序"方式安装，并通过带签名的 GitHub Release 自我更新。

本文件是所有 coding agent 的唯一说明来源。`CLAUDE.md` 只引用它，其他工具的说明文件也应如此，不要另写一份。

## 常用命令

```sh
npm ci                  # 安装依赖（Node 24）
npm run verify          # 格式检查 + 类型检查 + 单元测试 + 打包 + 安装包校验，改完必跑
npm run verify:browser  # 浏览器端到端测试，需要先 npm run package，并设置 CHROME_BIN
npm run format          # 用 Prettier 格式化
```

`CHROME_BIN` 指向 Chrome for Testing 的可执行文件。本地没有时可以运行 `npx @puppeteer/browsers install chrome@152.0.7977.42`，它会打印安装路径。

## 改了什么就跑什么

| 改动范围 | 必须通过 |
| --- | --- |
| 任何改动 | `npm run verify` |
| `panel.html`、`setup.html`、`src/panel*.ts`、`src/update-ui.ts`、`src/update-setup.ts`、`src/styles/`、`src/i18n/` | 另加 `npm run verify:browser` |
| `src/worker.ts`、`src/page.ts`、`src/capture.ts`、`src/storage.ts`、`src/core.ts` | 另加 `npm run verify:browser` |
| `src/update-*.ts`、`scripts/build.mjs`、`scripts/package.mjs`、`public/manifest.json` | 另加 `npm run verify:browser`，并说明对已安装用户的影响 |
| 只改文档（根目录的 `.md`、`docs/`、`.claude/` 下的 `.md`） | 不需要本地验证。CI 会跳过构建和浏览器测试，十几秒完成 |

没有跑的检查要在汇报里写明，不要写成"已验证"。

## 项目地图

| 部分 | 文件 |
| --- | --- |
| 读取商品页评论（内容脚本） | `src/capture.ts`（页面主世界，旁听评论响应）、`src/page.ts`（操作排序与翻页）、`src/source.ts`（解析响应） |
| 任务、断点、下载 | `src/worker.ts`、`src/storage.ts`、`src/offscreen.ts` |
| 评论模型与完整性校验 | `src/core.ts` |
| 导出格式、筛选、图片预检 | `src/formats.ts`、`src/export.ts`、`src/media.ts` |
| 侧栏与设置页 | `panel.html`、`setup.html`、`src/panel.ts`、`src/panel-model.ts`（显示什么，纯函数）、`src/update-ui.ts`、`src/update-setup.ts` |
| 样式 | `src/styles/tokens.css`（颜色、间距、圆角，含深色）、`base.css`、`components.css`、`panel.css`、`setup.css` |
| 界面文案 | `src/message.ts`、`src/i18n/` |
| 自更新 | `src/update-*.ts`、`scripts/release.mjs`、`.github/workflows/publish.yml` |
| 构建与打包 | `scripts/build.mjs`、`scripts/package.mjs` |
| 文档配图 | `scripts/screenshots.mjs` 生成 `docs/images/` |

更完整的说明在 [docs/architecture.md](docs/architecture.md) 和 [docs/development.md](docs/development.md)。

## 不能破坏的约束

每一条都有测试看守。测试失败时先理解它在保护什么，不要改测试让它通过。

1. **已发布的版本必须能装上新版本。** 已安装的客户端用它自己那一版的校验器检查新安装包。所以：
   - 除 `manifest.json` 外，安装包里的所有文件都在 `versions/<版本号>/` 下，文件名和目录名以字母或数字开头。
   - 清单不使用 `default_locale`、`__MSG_`、`key`；`name` 保持 `TikTok Shop Reviews Exporter`；不加带文件路径的新字段。
   - 不使用 Chrome 的 `_locales/` 目录，界面文案走 `src/i18n/`。
   - 看守：`tests/package.test.mjs`（用 `tests/releases/` 里冻结的旧校验器）和 `TKSHOP_UPDATE_FROM` 升级测试。`tests/releases/` 下的文件是已发布版本的原样拷贝，不得修改。
2. **`panel.html`、`setup.html`、`offscreen.html`、`worker.js` 的文件名不变。** 后台只接受来自这两个页面地址的消息，更新校验器也按这些名字找文件。
3. **消息通道名不变**：`tk-panel`、`tk-ui-event`、`tk-update`、`tk-update-changed`、`tk-page`、`tk-blob`。
4. **IndexedDB 的库名、版本和已有字段的类型不变。** 用户升级后要能继续用原来的采集断点。需要新信息时加新字段，旧数据在 `src/storage.ts` 的 `load()` 里归一化。
5. **界面文案只写在消息目录里。**
   - 后台和内容脚本只产出消息键和参数（`msg()`、`fail()`），不拼句子。
   - 页面里的静态文字用 `data-i18n="键"`，HTML 里不写文字。
   - 新增文案时同时改 `src/i18n/locales/zh-CN.ts` 和 `en.ts`。键要完整写出，不要用字符串拼出键名。
   - 看守：`tests/i18n.test.ts`。
6. **测试依赖的 DOM 契约**：元素 id、`hidden` 和 `disabled` 属性的语义、`data-phase`、`data-msg`、`data-tone`。显示与隐藏用 `hidden` 属性，不用 class。
   - 颜色、间距、圆角只用 `src/styles/tokens.css` 里的变量，新颜色要同时给出浅色和深色的值。
   - 字体写在 `body` 上：Chrome 会给扩展页面的 `body` 注入自己的字号和字体。
   - 改了界面后重新生成配图：`npm run build && node scripts/screenshots.mjs`，加 `--all-dark` 可以检查每个状态的深色效果。
7. **最低支持 Chrome 120。** 不能用的 CSS：`light-dark()`、锚点定位、`field-sizing`、`interpolate-size`、`scrollbar-color`。不能用的 JS：迭代器助手、`Set.prototype.union` 等集合方法、`Array.fromAsync`。构建只降级语法，不补 API。
8. **权限只能有意修改。** `public/manifest.json` 的 `permissions`、`host_permissions`、内容脚本匹配范围有快照测试。修改它们需要维护者同意，并同步更新 README 和 [docs/privacy.md](docs/privacy.md)。
9. **版本号在三个文件里一致**：`package.json`、`package-lock.json`、`public/manifest.json`。用 `node scripts/bump-version.mjs <版本>` 修改，它同时把当前已发布的版本加入升级测试。
10. **所有改动经 PR 进入 `main`。** `main` 只接受基于它最新提交、且 `source` 和两个 `test` 检查通过的 PR，没有人可以绕过。合并后不会再跑一遍，所以不要靠"合并后再看"。

## 需要维护者本人确认的操作

以下操作 agent 可以准备好，但要停下来等人明确同意：

- 推送 `v*` 标签、创建或编辑 GitHub Release。
- 修改 `src/update-key.ts`、`.github/workflows/publish.yml`、`scripts/release.mjs`、`scripts/release-source.mjs`。
- 修改清单里的权限、主机权限或内容脚本匹配范围。
- 修改 GitHub 仓库设置、分支规则、环境与 secrets。
- 引入新的运行时依赖，或让扩展访问新的第三方服务。

## 数据与隐私

- 不要把真实的评论、导出的 CSV、浏览器抓包（HAR）或店铺信息提交进仓库，也不要贴进 issue 和 PR。`exports/` 等目录已被忽略。
- 测试只使用 `tests/fixtures.ts` 和 `tests/shop-fixture.html` 里的合成数据。需要新样例时照着合成，不要从真实页面复制。
- 扩展不收集遥测，不连接自建服务器。新增任何对外请求都属于上面"需要确认"的范围。

## 提交与 PR

- 提交信息用英文，一行祈使句，说明这次改动的效果，例如 `Restore the update badge from the cache when Chrome restarts`。
- 一个 PR 做一件事。用户可见的变化写进 `CHANGELOG.md` 的 `Unreleased`。
- PR 描述按模板填写：改了什么、怎么验证的、是否影响已安装用户的升级。
- AI 参与编写的提交保留 `Co-Authored-By` 署名。提交者本人对内容负责，需要读过并理解每一处改动。

## 常见任务

前两项任务各有一份流程文件。开始之前必须先把它完整读一遍，再按其中的顺序做，不要凭经验自行安排步骤。这些文件在 `.claude/skills/` 下，Claude Code 会自动加载，其他工具需要自己打开。

- **新增导出格式**：先读 `.claude/skills/add-export-format/SKILL.md`。
- **发布新版本**：先读 `.claude/skills/release/SKILL.md`，再读 [docs/release.md](docs/release.md)。流程里标注"停下来确认"的步骤，要等维护者明确同意后才能继续。
- **新增一条界面文案**：在 `zh-CN.ts` 加键，在 `en.ts` 加同名键，用 `t('键')`（页面）或 `msg('键')`（后台）引用，跑 `npm test`。

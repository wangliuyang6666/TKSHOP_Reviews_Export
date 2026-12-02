# 开发指南

## 环境

- Node.js 24 和 npm（仓库里的 `.nvmrc` 写的是 24）。测试直接运行 `.ts` 文件，依赖 Node 自带的类型擦除。
- 构建用 TypeScript 和 Vite，没有界面框架。唯一的运行时依赖是打包解包用的 `fflate`。
- 浏览器测试用 `puppeteer-core` 驱动 Chrome for Testing。

```sh
npm ci
npm run verify
```

## 命令

| 命令 | 作用 |
| --- | --- |
| `npm run build` | 构建到 `dist/`，可直接在 `chrome://extensions` 加载 |
| `npm run package` | 构建并打出 `release/TKSHOP-Reviews-Exporter-<版本>.zip` |
| `npm run typecheck` | TypeScript 类型检查（`src/`） |
| `npm test` | 单元测试（`tests/*.test.ts`） |
| `npm run test:package` | 打包，并用当前和已发布版本的校验器检查安装包 |
| `npm run verify` | 格式检查、类型检查、单元测试、安装包校验，提交前必跑 |
| `npm run verify:browser` | 全部浏览器端到端测试 |
| `npm run format` | 用 Prettier 格式化 |

只改文档的 PR 不需要这些：CI 判断出 PR 只动了文档后会跳过构建和浏览器测试，详见 [release.md](release.md#什么时候跑哪些检查)。

## 在 Chrome 里试用开发版

1. `npm run build`。
2. 打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择 `dist/`。
3. 改代码后重新构建，在扩展卡片上点「重新加载」。

构建产物放在 `dist/versions/<版本号>/`，根目录只有 `manifest.json`。这个布局是自更新的基础，见 [architecture.md](architecture.md#自更新)。

## 浏览器测试

```sh
npx @puppeteer/browsers install chrome@152.0.7977.42
export CHROME_BIN="<打印出来的可执行文件路径>"
npm run package
npm run verify:browser
```

`verify:browser` 依次运行：

| 测试 | 内容 |
| --- | --- |
| `node tests/update-browser.mjs` | 绑定安装目录、重启后权限保留、任务进行中等待、一键更新到下一版本，然后用更新后的目录跑一遍 `tests/browser.mjs` |
| `TKSHOP_UPDATE_FROM=<版本> node tests/update-browser.mjs` | 对 `tests/releases/` 里每个比当前构建旧的版本：安装它，一键更新到当前构建 |
| `TKSHOP_TEST_LOCALE=en node tests/browser.mjs` | 在英文界面下跑采集与导出全流程 |

`tests/browser.mjs` 用 `tests/shop-fixture.html` 和请求拦截搭出一个合成的商品页，92 条合成评论，覆盖：验证中断与恢复、分页断点、三种 CSV、星级与带图筛选、图片失败、取消下载、重复下载、替换批次，以及逐语言检查界面文案。

测试全程无界面运行，使用临时的浏览器配置目录。`update-browser.mjs` 会在用户主目录下创建并清理 `tkshop-update-browser-*` 临时目录（Windows 的临时目录在受保护的 AppData 里，不能用来测试写入）。

### 环境变量

| 变量 | 作用 |
| --- | --- |
| `CHROME_BIN` | Chrome for Testing 可执行文件，必填 |
| `TKSHOP_TEST_LOCALE` | 界面语言，`zh-CN`（默认）或 `en`。通过扩展自己的语言设置固定，各平台行为一致 |
| `TKSHOP_UPDATE_FROM` | 从 `tests/releases/` 里的哪个已发布版本升级 |
| `TKSHOP_TEST_EXTENSION_DIR` | 让 `tests/browser.mjs` 测试指定目录里的扩展，默认 `dist` |

### 最低支持版本 Chrome 120

CI 在 Windows 上用 Chrome 120.0.6099.109 再跑一遍。新版 puppeteer 不支持它，所以临时换用旧驱动：

```sh
npx @puppeteer/browsers install chrome@120.0.6099.109
npm install --no-save --package-lock=false --ignore-scripts puppeteer-core@21.8.0
CHROME_BIN="<Chrome 120 路径>" node tests/update-browser.mjs
npm ci   # 恢复依赖
```

写 CSS 和 JS 时要避开 Chrome 120 没有的特性，清单见 [AGENTS.md](../AGENTS.md#不能破坏的约束)。

## 界面与配图

- 侧栏显示什么由 `src/panel-model.ts` 的纯函数决定，`tests/panel.test.ts` 覆盖它；`src/panel.ts` 只负责把结果写到页面上。
- 样式变量在 `src/styles/tokens.css`，深色模式在同一个文件里用 `prefers-color-scheme` 覆盖。
- README 的配图由脚本生成，使用测试里的合成商品页，不含任何真实数据。改了界面后运行：

```sh
npm run build
node scripts/screenshots.mjs            # 写入 docs/images/<语言>/
node scripts/screenshots.mjs --all-dark # 另外为每个状态生成深色版，用于检查
```

提交前请删除多余的 `*-dark.png`，仓库里只保留 `filters-dark.png`。

## 界面文案

- 文案目录在 `src/i18n/locales/`。`zh-CN.ts` 决定有哪些键，`en.ts` 的类型由它推导，缺键或参数不符会编译失败。
- 后台和内容脚本用 `msg('键', 参数)` 或 `throw fail('键')` 产出消息，页面用 `t('键')` 或 `show(消息)` 渲染。
- 页面里的静态文字写成 `data-i18n="键"`，属性写成 `data-i18n-placeholder`、`data-i18n-aria-label`、`data-i18n-title`。
- 页面会把显示内容对应的键写到 `data-msg`、语气写到 `data-tone`、任务阶段写到 `data-phase`。测试断言这些属性，再从目录取期望的文字，不在测试里写死文案。

## 新增导出格式

在 `src/formats.ts` 注册格式名称、是否需要目标商品、跳过规则、图片规则和列映射，用官方模板写测试。步骤见 [.claude/skills/add-export-format/SKILL.md](../.claude/skills/add-export-format/SKILL.md)。

## 用 AI agent 开发

[AGENTS.md](../AGENTS.md) 是给 agent 的工作说明。Google 提供了面向扩展开发的 [agent 指南](https://developer.chrome.com/docs/extensions/ai/build-with-ai)，Chrome DevTools MCP 可以让 agent 在 Chrome 里加载、重载和[调试扩展](https://developer.chrome.com/docs/devtools/agents/extensions)。用 agent 操作浏览器时，请使用单独的测试用浏览器配置，不要让它接触你登录了真实店铺的浏览器。

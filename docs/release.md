# 发布流程

发布会把签过名的代码送达所有开启了一键更新的用户。流程的目标是：只有通过完整验收、位于 `main` 上的提交才会被签名，而且被签名的就是被测试的那一份安装包。

## 概览

```text
改版本号并合入 main ──▶ 推送 vX.Y.Z 标签 ──▶ Check and release（验收）
                                                    │ 上传被测试的安装包
                                                    ▼
                                         Publish signed release（签名发布）
                                                    │
                                                    ▼
                               GitHub Release：ZIP + update.json + update.sig
```

## 步骤

一个版本只需要一个 PR。

1. **改版本号。** `node scripts/bump-version.mjs <版本>` 一次完成三件事：把当前已发布的版本加入升级测试（见下文）；同步 `package.json`、`package-lock.json`、`public/manifest.json`；在 `CHANGELOG.md` 里开出新小节和比较链接。
2. **验证并合入 `main`。** `npm run verify` 和 `npm run verify:browser` 都要通过，然后开 PR，CI 通过后合并。
3. **推送标签。** 在 `main` 的提交上打 `vX.Y.Z` 标签并推送。
4. **自动验收**（`.github/workflows/release.yml`）。
   - 检查标签格式、标签提交在 `main` 上、标签与清单版本一致。
   - 在 Windows 和 macOS 上跑格式检查、类型检查、单元测试、打包、安装包校验和浏览器测试。Windows 上另用 Chrome 120 回归。
   - macOS 任务把 `release/*.zip` 上传为 `tested-package`。
5. **签名发布**（`.github/workflows/publish.yml`，始终使用 `main` 上的定义）。
   - `scripts/release-source.mjs` 复核：验收运行来自本仓库对该标签的推送且全部成功；标签仍指向被测试的提交；标签处的 `src/update-key.ts` 与 `main` 一致；恰好有一份未过期的 `tested-package`。
   - 签名任务在 `release` 环境里运行，需要维护者在 Actions 页面批准后才开始。
   - 读取签名私钥，对下载到的那份安装包签名，生成 `update.json` 和 `update.sig`。不会重新构建。
   - 先创建草稿 Release 并上传，下载回来验签并逐字节比对，通过后才公开并标记为最新版。
   - 最后不带凭据从公开地址再下载并验签一次。
6. **发布之后。** 把 Release 正文换成更新日志里这一版的内容。不需要再开 PR。

给 agent 的逐步清单在 [.claude/skills/release/SKILL.md](../.claude/skills/release/SKILL.md)。

## 什么时候跑哪些检查

| 时机 | 跑什么 |
| --- | --- |
| PR 改了代码、配置或测试 | 全套：两个系统上的构建、单元测试、安装包校验和浏览器测试 |
| PR 只改了文档 | 三项检查照常报告，但跳过构建和浏览器测试，十几秒完成 |
| 合并到 `main` | 不再重复跑。`main` 只接受基于它最新提交且检查通过的 PR，合并进来的就是测过的内容 |
| 推送 `v*` 标签 | 全套再跑一遍，签名用的就是这一轮产出的安装包 |

"只改了文档"按 `.github/prose-paths.txt` 里的路径判断：根目录的 `.md`、`docs/`、`.claude/` 下的 `.md` 和 `LICENSE`。PR 里只要有一个文件不在其中，就跑全套。

## 签名

- 算法：ECDSA P-256 + SHA-256，64 字节的 IEEE-P1363 签名。
- 被签名的内容是 `update.json`：`{product, version, asset, size, sha256}`。
- 公钥写在 `src/update-key.ts`。私钥是 `release` 环境的 secret `UPDATE_SIGNING_PRIVATE_KEY`，该环境只允许 `main` 分支使用。

任何人都可以独立验证一个版本：把 ZIP、`update.json`、`update.sig` 下载到同一目录，运行

```sh
node scripts/release.mjs verify <目录> <版本号>
```

## 失败与重试

- **验收失败**：修复后发布新的补丁版本。不要移动或重打已推送的标签。
- **签名或上传中断**：在 Actions 里手动运行 `Publish signed release`，输入该标签那次 `Check and release` 的运行 ID。重跑是幂等的。
- **已发布的版本有问题**：不要删除 Release，尽快发布修复版本。扩展只会升级，不会降级。

## 把已发布的版本加入升级测试

已安装的客户端用它自己那一版的校验器检查新安装包。为了保证之后的版本仍能被它安装，`tests/releases/<版本>/` 里保存着每个已发布版本的安装包和校验器的冻结拷贝：

- `tests/package.test.mjs` 用每一个冻结的校验器检查新安装包。
- `node scripts/verify-browser.mjs upgrades` 对每一个比当前构建旧的版本跑一遍真实升级。

这一步不需要手工做。`scripts/bump-version.mjs` 在改版本号之前会调用 `scripts/freeze-release.mjs`，从公开的 Release 下载当前版本的安装包、用内置公钥验签，再连同该标签处的校验器一起写入 `tests/releases/`。所以一个版本会在准备它的下一个版本时被纳入测试。

## 关于密钥轮换

发布流程要求标签处的公钥与 `main` 一致，而已安装的客户端只信任它内置的公钥。直接更换公钥会让所有现有用户无法验证新版本。如果将来必须轮换，需要先发布一个同时信任新旧两把公钥、仍由旧私钥签名的过渡版本，等用户升级后再切换。在此之前不要修改 `src/update-key.ts`。

## 仓库名与产品标识

签名内容里的 `product` 字段和更新地址都包含仓库路径 `wangliuyang6666/TKSHOP_Reviews_Export`。重命名或迁移仓库会让已安装的客户端找不到更新，需要和密钥轮换一样安排过渡版本。

---
name: release
description: 发布这个扩展的新版本。在用户要求发版、打标签或准备 Release 时使用。
---

# 发布新版本

发布会把签过名的代码推送给所有开启了一键更新的用户，而且无法撤回。一个版本只需要一个 PR。按顺序做，标注"停下来确认"的地方要等维护者明确同意。

## 1. 准备

1. 确认在 `main` 的最新提交上，工作区干净。
2. 读 `CHANGELOG.md` 的 `Unreleased`，和 `git log <上一个标签>..HEAD` 对照，补全遗漏的用户可见变化。
3. 按变化的性质提出版本号（修复用补丁号，新功能用次版本号），向维护者确认。

## 2. 改版本号

```sh
git fetch origin --tags
node scripts/bump-version.mjs <版本号>
```

这一条命令会：

- 把当前这个已发布的版本加入 `tests/releases/`（从公开的 Release 下载安装包并验签，连同它的校验器一起冻结），这样新版本会被它检查，并实测从它升级；
- 同步 `package.json`、`package-lock.json`、`public/manifest.json` 的版本号；
- 在更新日志里开出新版本的小节和比较链接。

检查更新日志小节的内容和日期。如果脚本提示校验器里有它替换不了的引用，按提示手工冻结，不要改校验逻辑。

## 3. 验证

```sh
npm run verify
npm run verify:browser
```

两条都要通过。`verify:browser` 会实测从 `tests/releases/` 里每个已发布版本升级到当前构建。

## 4. 合入 main

提交（例如 `Release 0.4.1`），开 PR，CI 通过后合并。

## 5. 打标签（停下来确认）

向维护者展示：版本号、更新日志小节、将要打标签的提交。得到明确同意后：

```sh
git tag -a v<版本号> <main 上的提交> -m "v<版本号>: <一句话概述>"
git push origin v<版本号>
```

之后是自动的：`Check and release` 在 Windows 和 macOS 上验收这个标签，`Publish signed release` 启动后停在 `release` 环境的审批上。请维护者在 Actions 页面批准，批准后它为验收过的那份安装包签名并发布。

## 6. 发布之后

1. 确认 Release 下有安装包、`update.json`、`update.sig`，并独立验签：下载到同一目录后运行 `node scripts/release.mjs verify <目录> <版本号>`。
2. 把 Release 正文换成更新日志里这一版的内容（修改公开内容，停下来确认后用 `gh release edit`）。

不需要再开 PR：这个版本会在下一次运行 `bump-version.mjs` 时自动加入升级测试。

## 出错时

- 验收失败：修复后发布新的补丁版本。不要移动或重打已推送的标签。
- 签名或上传中断：在 `Publish signed release` 里手动运行，填入标签那次 `Check and release` 的运行 ID。不要重新打标签。
- 已发布的版本有严重问题：不要删除 Release 或标签，尽快发布修复版本。

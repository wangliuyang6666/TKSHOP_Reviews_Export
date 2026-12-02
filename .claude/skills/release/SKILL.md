---
name: release
description: 发布这个扩展的新版本。在用户要求发版、打标签或准备 Release 时使用。
---

# 发布新版本

发布会把签过名的代码推送给所有开启了一键更新的用户，而且无法撤回。按顺序做，每个停顿点都要等维护者明确同意。

## 1. 准备

1. 确认在 `main` 的最新提交上，工作区干净，CI 是绿的。
2. 读 `CHANGELOG.md` 的 `Unreleased`，和 `git log <上一个标签>..HEAD` 对照，补全遗漏的用户可见变化。
3. 按变化的性质提出版本号（修复用补丁号，新功能用次版本号），向维护者确认。

## 2. 改版本号

```sh
node scripts/bump-version.mjs <版本号>
```

它会同步 `package.json`、`package-lock.json`、`public/manifest.json`，并在更新日志里开出新版本的小节。检查小节内容和日期。

## 3. 验证

```sh
npm run verify
npm run verify:browser
```

两条都要通过。`verify:browser` 包含"从 `tests/releases/` 里每个已发布版本升级到当前构建"的测试。

## 4. 合入 main

提交（例如 `Release 0.4.1`），开 PR，等 CI 通过后合并。

## 5. 打标签（停下来确认）

向维护者展示：版本号、更新日志小节、将要打标签的提交。得到明确同意后：

```sh
git tag v<版本号> <main 上的提交>
git push origin v<版本号>
```

之后的流程是自动的：`Check and release` 在 Windows 和 macOS 上验收，`Publish signed release` 为同一份安装包签名并发布。发布任务如果配置了审批，需要维护者在 GitHub 上批准。

## 6. 发布之后

1. 等 `Publish signed release` 完成，确认 Release 下有安装包、`update.json`、`update.sig`。
2. 把 Release 正文改成更新日志里这一版的内容（经维护者同意后用 `gh release edit`）。
3. 把刚发布的版本加入升级测试，这样下一个版本会被它的校验器检查：
   - 新建 `tests/releases/<版本号>/`。
   - 放入 Release 里的安装包（用 `update.json` 里的 SHA-256 核对）。
   - 放入 `git show v<版本号>:src/update-package.ts` 的原样拷贝，文件头加上"冻结拷贝"的说明。如果它引用了别的模块，把引用改成能独立运行的最小形式，不要改校验逻辑。
   - 把 `.github/workflows/release.yml` 里的 `TKSHOP_UPDATE_FROM` 改为这个版本。

## 出错时

- 签名或上传中断：在 `Publish signed release` 里手动运行，填入标签那次 `Check and release` 的运行 ID。不要重新打标签。
- 已发布的版本有严重问题：不要删除 Release 或标签，尽快发布修复版本。

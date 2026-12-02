# 安全策略 / Security Policy

## 报告漏洞 / Reporting a vulnerability

请不要为安全问题开公开 issue。请使用本仓库 **Security → Report a vulnerability**（GitHub 私密漏洞报告）。请尽量说明受影响的版本、复现步骤和可能的影响。维护者会尽快回复。

Please do not open a public issue for a security problem. Use **Security → Report a vulnerability** on this repository (GitHub private vulnerability reporting). Include the affected version, steps to reproduce and the impact. The maintainer will reply as soon as possible.

## 支持的版本

只有最新发布的版本会收到安全修复。扩展会提示已安装的用户更新。

## 特别关注的范围

- **更新链路。** 扩展从本仓库的 GitHub Release 下载安装包，用内置的 ECDSA P-256 公钥（`src/update-key.ts`）验证签名、产品名、版本号、大小和 SHA-256，再检查包内每个文件的路径，全部通过后才写入安装目录。能让扩展安装未经签名的代码、写出安装目录之外、或降级到旧版本的问题，都属于高危。
- **页面边界。** `src/capture.ts` 运行在 TikTok 页面的主世界里，它发出的数据在内容脚本、后台和侧栏之间逐级校验。能让网页内容在扩展页面里执行、或让扩展把数据发往非预期地址的问题，属于高危。
- **CSV 内容。** 买家填写的文字会进入表格文件。通用格式对可能被当成公式的内容做了转义。能绕过转义的问题请报告。

## 独立验证一个版本

从 Release 下载安装 ZIP、`update.json` 和 `update.sig` 到同一个目录，然后运行：

```sh
node scripts/release.mjs verify <目录> <版本号>
```

## 签名密钥

签名私钥只保存在 GitHub 的 `release` 环境里，不在仓库和任何开发机上。发布流程见 [docs/release.md](docs/release.md)。

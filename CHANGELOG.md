# 更新日志

本文件记录每个版本里用户能感知的变化，格式参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### 新增

- 界面支持简体中文和英文。默认跟随浏览器语言，可以在侧栏里切换。

### 变更

- 扩展描述改为中英双语，工具栏图标的提示改为扩展名称。
- Chrome 界面为非中文的用户，升级后界面会显示为英文，可以在侧栏的语言选项里改回中文。
- 通用分析 CSV 的列名保持中文不变。

### 修复

- Chrome 重启后，工具栏图标的 NEW 徽标会从缓存恢复，不再暂时消失。

### 维护

- 每次构建都会用已发布版本的校验器检查新安装包，并实际测试从 0.3.0 一键升级到新版本。
- 新增许可证（MIT）、贡献指南、安全策略和面向 AI agent 的工作说明。

## [0.3.0] - 2026-12-02

### 新增

- 一键更新。在侧栏设置更新目录后，扩展每 6 小时检查一次正式版，点击「立即更新」即可校验签名、安装并重载。
- 采集、图片预检或 CSV 下载进行中时，更新会等待任务结束或暂停后再继续。
- 安装包、`update.json` 和 `update.sig` 可以用扩展内置的公钥独立验签。

### 已知问题

- Chrome 重启且上次检查仍在 6 小时缓存期内时，NEW 徽标可能暂时消失。侧栏仍会显示可用版本。

## [0.2.1]

0.2 系列没有单独发布到 GitHub Releases。

### 新增

- 按星级和买家图片筛选评论。
- 同一批评论可以导出为多种 CSV 格式并反复下载。

## [0.1.0] - 2026-12-01

### 新增

- 在 TikTok Shop 美国站商品页采集评论文字和买家图片，支持在登录或验证后从断点继续。
- 导出可上传到 Okendo 的 CSV，每一行都写入 `status=pending`，评论以待审核状态导入。

[Unreleased]: https://github.com/wangliuyang6666/TKSHOP_Reviews_Export/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/wangliuyang6666/TKSHOP_Reviews_Export/compare/v0.1.0...v0.3.0
[0.1.0]: https://github.com/wangliuyang6666/TKSHOP_Reviews_Export/releases/tag/v0.1.0

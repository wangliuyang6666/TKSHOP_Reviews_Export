# 参与贡献

感谢你愿意改进这个项目。提问、报告问题、补充文档和提交代码都欢迎。

## 报告问题和提建议

- 使用 [issue 模板](https://github.com/wangliuyang6666/TKSHOP_Reviews_Export/issues/new/choose)。请写明扩展版本、Chrome 版本和复现步骤，并抄下侧栏显示的提示原文。
- 安全问题请按 [SECURITY.md](SECURITY.md) 私密报告。
- **不要粘贴真实的买家评论、导出的 CSV、抓包文件或店铺链接。** 需要举例时请打码或改写。

## 开发环境

需要 Node.js 24 和 npm。

```sh
git clone https://github.com/wangliuyang6666/TKSHOP_Reviews_Export.git
cd TKSHOP_Reviews_Export
npm ci
npm run verify
```

`npm run verify` 依次做格式检查、类型检查、单元测试、打包和安装包校验。构建结果在 `dist/`，可以在 `chrome://extensions` 里用"加载已解压的扩展程序"直接加载。

浏览器端到端测试需要 Chrome for Testing：

```sh
npx @puppeteer/browsers install chrome@152.0.7977.42
export CHROME_BIN="<上一条命令打印的可执行文件路径>"
npm run package
npm run verify:browser
```

更多细节见 [docs/development.md](docs/development.md)，代码结构见 [docs/architecture.md](docs/architecture.md)。

## 提交改动

1. 从 `main` 新建分支。一个 PR 只做一件事。只改文档的 PR 会跳过构建和浏览器测试，很快就能合并。
2. 改动涉及界面、采集、导出或更新时，除了 `npm run verify` 还要跑 `npm run verify:browser`。对照表在 [AGENTS.md](AGENTS.md#改了什么就跑什么)。
3. 用户能感知的变化写进 [CHANGELOG.md](CHANGELOG.md) 的 `Unreleased`。
4. 提交信息用英文，一行祈使句，说明改动的效果。
5. 按模板填写 PR 描述。界面改动请附截图。

### 几条必须遵守的约束

这个扩展通过签名更新直接送达用户，有些约束一旦破坏就无法补救。完整列表在 [AGENTS.md](AGENTS.md#不能破坏的约束)，最要紧的是：

- 已发布的版本必须能装上新版本，所以不要改变安装包的文件布局和清单里的固定字段。
- 界面文案只写在 `src/i18n/` 的消息目录里，中文和英文都要有。
- 权限和主机权限只能在维护者同意后修改。
- 最低支持 Chrome 120。

## 使用 AI 工具

这个项目的开发大量使用 AI coding agent，也欢迎你这样做。请注意：

- 让 agent 先读 [AGENTS.md](AGENTS.md)。它写明了命令、约束和哪些操作必须由人确认。
- 你对提交的内容负责。请读过并理解每一处改动，并亲自确认验证命令确实通过。
- AI 参与编写的提交请保留 `Co-Authored-By` 署名。
- 不要把真实评论或店铺数据交给 agent 当测试样例。

## 许可

提交贡献即表示你同意以 [MIT 许可证](LICENSE) 授权你的贡献。

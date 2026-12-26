# 开发与提交

本仓库以 Windows x64 上的深色 Codex 模式为目标。变更前先阅读[框架设计](docs/architecture.md)与[安全边界](SECURITY.md)。

- 更新客户端适配时，把版本、选择器和识别规则放在 `src/adapter`。请补充脱敏的结构测试，覆盖缺少标记和同时出现多个候选控件的情况。
- 修改视觉效果时，颜色、图片和槽位属于 `themes`。跨主题的定位算法属于 `src/renderer`。禁止通过主题改变正文宽度、滚动位置、输入行为或授权选项。
- 修改启动器时，覆盖不支持的版本、已有实例、非预期窗口、托盘退出、前台中断和清理。安装脚本只管理当前用户的主题目录和主题快捷方式。不要附带自动启动、开发机配置或真实用户数据。
- 保留来源与许可。使用 UTF-8，格式遵循 `.editorconfig`。源码包只收录 `scripts/package.py` 指定的文件。新文件需要同步检查打包清单。

## 本地检查

使用已有的 Node.js 24 和 Python 3.13。浏览器测试使用 [Playwright 版本清单](tests/requirements.txt) 与 Chromium。若浏览器安装在自定义位置，可将 `CAS_CHROMIUM` 设为本机已有的 Chromium 可执行文件路径。

```powershell
npm run check
npm test
npm run test:browser
npm run pack:local
```

`npm run check:desktop` 是 Windows 可选静态检查，需要对应商店包。`python -X utf8 tests/check_preview.py --render` 会更新网页截图。`python -X utf8 tests/check_renderer.py --shots build/renderer` 生成结构测试截图，只作本地调试。请不要将两者标成实机截图。

提交前核对 `git status --short`、`git diff --check` 和 `git diff --cached --check`。说明测试环境、通过项目和未验证范围。涉及视觉资产时按 [ASSETS.md](ASSETS.md) 核对来源。

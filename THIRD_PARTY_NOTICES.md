# 第三方代码与致谢

## Bocchi Codex Theme

基于 [Eltamako/bocchi-codex-theme v2.21.0](https://github.com/Eltamako/bocchi-codex-theme/blob/26fd9eb27117db3e3c45a84b7cf62799bee14b91/README.md)，固定参考提交 `26fd9eb27117db3e3c45a84b7cf62799bee14b91`。Copyright (c) 2026 Bocchi Codex Theme contributors。完整许可见 [Bocchi-Codex-Theme.txt](licenses/Bocchi-Codex-Theme.txt)。

| 来源 | 使用范围 |
| --- | --- |
| [theme/adapter.json](https://github.com/Eltamako/bocchi-codex-theme/blob/26fd9eb27117db3e3c45a84b7cf62799bee14b91/theme/adapter.json) 与 [theme/renderer.js](https://github.com/Eltamako/bocchi-codex-theme/blob/26fd9eb27117db3e3c45a84b7cf62799bee14b91/theme/renderer.js#L993-L1115) | 保留部分控件选择器、可见性与页面归属检查，重写 Codex 模式的适配和装饰。 |
| [engine/common-windows.ps1](https://github.com/Eltamako/bocchi-codex-theme/blob/26fd9eb27117db3e3c45a84b7cf62799bee14b91/engine/common-windows.ps1) | 参考 Windows 商店包识别与激活流程。当前实现通过包清单注册的应用别名启动。 |
| [engine/runtime.mjs](https://github.com/Eltamako/bocchi-codex-theme/blob/26fd9eb27117db3e3c45a84b7cf62799bee14b91/engine/runtime.mjs) 与 [管理主题.ps1](https://github.com/Eltamako/bocchi-codex-theme/blob/26fd9eb27117db3e3c45a84b7cf62799bee14b91/管理主题.ps1) | 沿用主页面地址校验和加载器失联恢复的设计，改为前台单窗口运行。 |
| [tools/test-renderer.mjs](https://github.com/Eltamako/bocchi-codex-theme/blob/26fd9eb27117db3e3c45a84b7cf62799bee14b91/tools/test-renderer.mjs) | 参考最小页面结构与切换场景，独立编写离线测试。 |

未打包上游的发行程序、壁纸、贴纸、客户端截图或 Node.js 二进制。

## Codex Dynamic Skin

[CCDawn/Codex-Dynamic-Skin](https://github.com/CCDawn/Codex-Dynamic-Skin/tree/5a0e74043b63ed9518ab37cdcf6865340a57006c) 是上述 Windows 加载实现的上游。Copyright (c) 2026 Codex Dream Skin Studio contributors。保留其 [MIT 许可](licenses/Codex-Dynamic-Skin.txt)。项目本身不依赖安装该主题管理器。

## 其他

Node.js、.NET Framework、Chromium、Python 和 Playwright 由用户或测试环境提供，源码包不分发这些工具。主题快捷方式引用本机图形启动器内置的图标，该图标来自编译时已安装的官方商店包。不要分发本机生成的可执行文件或官方图标。源码包和预览包不含这些文件。Codex、OpenAI 及原作名称用于说明适用产品与同人设计来源。图像许可边界见 [ASSETS.md](ASSETS.md)。

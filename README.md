<p align="center"><img src="assets/icon.png" width="88" alt="漫画塔的读书小企鹅"></p>
<h1 align="center">漫画塔 · MangaBabel</h1>
<p align="center">把英文和日文漫画收进本机书架，用自己选择的模型翻译、对照和校订。</p>
<p align="center"><a href="README.en.md">English</a> · <a href="https://github.com/qianhaoq/MangaBabel/releases/latest">桌面客户端下载</a> · <a href="plugin/README.md">DSH 插件</a> · <a href="docs/development.md">开发与构建</a></p>

![漫画塔首页，原创《夜邮》的黑白分镜与封面](docs/banner.webp)

## 下载 1.1.0

| 系统 | 下载 |
| --- | --- |
| macOS，Apple 芯片 | [DMG](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/MangaBabel-1.1.0-mac-arm64.dmg) |
| macOS，Intel | [DMG](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/MangaBabel-1.1.0-mac-x64.dmg) |
| Windows x64 | [安装程序](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/MangaBabel-1.1.0-win-x64-setup.exe) · [免安装 ZIP](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/MangaBabel-1.1.0-win-x64.zip) |
| Linux x64，glibc | [tar.gz](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/MangaBabel-1.1.0-linux-x64.tar.gz) |
| DeepSeek Harness | [插件](https://github.com/qianhaoq/MangaBabel/releases/download/v1.0.0/dsh-mangababel-1.0.0.tgz) · [配置说明](plugin/README.md) |

下载后可对照 [SHA-256 清单](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/SHA256SUMS.txt) 校验文件。macOS 包使用本地签名，未经过 Apple 开发者签名和公证，Windows 包未签名。系统可能提示无法验证发布者。请仅在信任来源时运行，也可[从源码构建](docs/development.md)。本版在 Apple 芯片 Mac 上实机验证，Intel 版通过 Rosetta 测试。Windows 和 Linux 完成交叉构建和包检查，尚未在对应系统上实机运行。

## 第一次打开

1. 打开 **《夜邮》→ 对照校译**。示例附带一页英文原稿和四句简中译文，离线就能切换原图、对照和嵌字，拖动气泡、修改译文并保存。
2. 在 **添加漫画** 中粘贴 [MANGA Plus 章节](https://mangaplus.shueisha.co.jp/viewer/1031311)、作品链接、少年 Jump+ 章节或作品 RSS。也可拖入 PNG、JPEG、WebP、CBZ 或 ZIP。其他站点可先存书签，再补充自己的图片。
3. 点左下角 **配置翻译模型**，选择服务商，填入自己的 API Key，读取模型列表或直接输入模型 ID。选择目标语言，保存偏好。测试连接会发送一句示例文本，可能计费。
4. 先试一页，核对人名后加入 **术语库**。可以只框选一句，也可以翻译整话。整话会跳过已有译文的页面，任务可停止和续译。
5. 已有译稿可点 **对照 → 润色本页**。展开对白列表选择要处理的句子，点 **生成建议**。核对原文和前后两版译文，勾选想保留的建议，点 **采用**，最后 **保存校对**。生成建议只向当前文字模型发送作品名、所选原文与译文、匹配的术语。云端服务可能计费。

![逐句核对英文原稿和中文译文](docs/compare.webp)

**书架与封面**　14 部预置作品使用集英社公开的日版第 1 卷封面，标识整个系列。联网时从出版社加载并缓存在本机。新链接按原站可用资料显示，本地导入默认使用首页。缺图时显示书名，可在「编辑收藏」中选择自己的图片。仓库和安装包不附带出版社封面或漫画正文。

**首页分镜**　「上次读到」搭配当前书的真实封面和本机已有的阅读页。还没读过或当前页没有缓存时，改用封面特写。没有图片时只显示书名和缺图提示。

**气泡嵌字**　旧译稿也会使用新排版。中文对白自动断行，窄长气泡可竖排，呐喊加重，深色底反白。原图保持不变。在「对照」中可手动换行，用「横 / 竖」切换字向，点色块依次切换黑底、白底和自动修底。原文与画面相叠时，自动修底可能留下痕迹，可重新框定文字。

**记忆与校对**　界面为简体中文，可选 [52 种目标语言及地区变体](server/languages.mjs)，包括简体中文、繁體中文、粵語、英语、日语和法语。客户端记住服务商、模型、目标语言、翻译风格、阅读模式与进度。每种译文和术语分别保存，切换语言可随时切回。已有任务沿用提交时的配置。

**阅读与导出**　`←` `→` 翻页，`1` `2` `3` 切换原图、对照和译文，`F` 专注阅读，`Esc` 退出。按 `⌘ K` 或 `Ctrl K` 搜索。阅读菜单可导出单语或双语 Markdown，打印译文或存为 PDF。[查看嵌字效果](docs/reader.webp)

## 选择翻译服务

| 方式 | 设置 |
| --- | --- |
| DeepSeek | 初始选项为 `deepseek-flash`。图像能力和账户可用性见 [DeepSeek 图像理解文档](https://api-docs.deepseek.com/zh-cn/guides/vision/)。 |
| 其他预设 | 支持 OpenAI、OpenRouter、阿里云百炼北京和国际站。使用对应站点的密钥和模型 ID。 |
| 自定义 API | 输入兼容 OpenAI Chat Completions 的 HTTPS 地址，例如 `https://example.org/v1`，也可填完整的 `/chat/completions` 地址。仅限本机回环地址可用 HTTP。若服务未提供 `/models`，可手动输入模型 ID。 |
| 本机 Ollama | 在本地翻译页选择已安装的视觉模型。默认名称为 `qwen4`，服务地址为 `127.0.0.1:11434`。模型权重需自行准备。 |

漫画页面需要能识别图像并输出结构化结果的模型。若翻译模型只支持文本，可在「高级设置」中为同一服务指定识图模型。先识图再翻译可能产生两次费用。「翻译中心 → 快速翻译」可单独测试文字。

## 在 DSH 中使用

在装有 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的同一台电脑上执行以下命令。其他配置可将 `web` 换成自己的配置名。

```sh
dsh plugin --profile web add https://github.com/qianhaoq/MangaBabel/releases/download/v1.0.0/dsh-mangababel-1.0.0.tgz
dsh web
```

打开漫画塔的 **DSH 插件 → 启用 DSH**。每次启动默认关闭，开启后可以查书架、读已保存的对白、在桌面端打开指定页。新增收藏、调用模型和修改长期偏好分别授权。

> 找到《夜邮》，把第一句临时译成法语，保持默认语言不变。

> 用我配置好的 DeepSeek 模型，把以后的漫画译成繁體中文，记住这个选择。

详见 [插件安装与 10 个工具](plugin/README.md)。DSH 自身的对话模型需要独立配置。工具返回的书名和对白可能进入 DSH 模型上下文，请仅在可信配置中启用。

## 本机数据与隐私

- 书架、页面和译稿保存在本机 SQLite 数据库。访问出版社封面、目录和原站页面需要联网。官方阅读器使用独立访客会话，受原站开放范围、地区和时效限制。请遵守原站条款，只导入、翻译或分享有权处理的内容。
- 云端翻译将选定图文与相关术语直接发送给你配置的服务。使用框选可限制图片范围。没有内置额度，服务商自行计费。机器译文与气泡位置可能有误，请核对原文。
- API Key 默认仅本次有效。勾选「记住密钥」会使用系统支持的 [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) 加密后另存。不可用时可仅在本次运行使用。书架备份和 DSH 工具不包含 API Key。
- **使用帮助 → 完整备份** 导出含页面、译文、术语、收藏和模型设置的 SQLite 文件。请妥善保管。JSON 导出仅供查看和处理文本。恢复到新资料目录时，先完全退出漫画塔，将原有 `library` 目录整体另存，再在新建的 `library` 目录中放入备份，命名为 `library.sqlite`。重启后按需重新配置密钥。

| 系统 | 桌面资料目录 |
| --- | --- |
| macOS | `~/Library/Application Support/MangaBabel/` |
| Windows | `%APPDATA%\MangaBabel\` |
| Linux | `$XDG_CONFIG_HOME/MangaBabel/`，默认 `~/.config/MangaBabel/` |

## 参与开发

使用 Node.js 24.13+ 的 24 系列或 26 及以上版本。运行 `npm ci` 和 `npm run desktop` 即可启动。完整命令、验证范围及跨平台打包见[开发指南](docs/development.md)。

应用和 DSH 插件采用 [MIT 许可](LICENSE)。[企鹅与《夜邮》](docs/artwork.md) 为项目创作。[霞鹜文楷](assets/fonts/OFL-WenKai.txt) 和 [马善政毛笔书法字体](assets/fonts/OFL.txt) 遵循 SIL OFL 1.1。其他依赖见[第三方许可](THIRD_PARTY_NOTICES.txt)。漫画与商标归各权利人所有，本项目独立开发，与出版方和模型服务商无隶属关系。

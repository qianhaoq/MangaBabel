<h1 id="readme" align="center">
  <img src="docs/readme/cover-zh.webp" width="100%" alt="漫画塔 · MangaBabel">
</h1>

<p align="center">
  <strong>自选模型，把译文嵌回漫画气泡。</strong><br>
  漫画塔是一款开源桌面应用，支持收藏英文和日文漫画、逐句校译和双语导出。
</p>

<p align="center">
  <a href="#下载"><img src="docs/readme/download-zh.svg" alt="下载桌面版"></a>
  <a href="#dsh-插件"><picture><source media="(max-width: 360px)" srcset="docs/readme/dsh-small.svg"><img src="docs/readme/dsh-zh.svg" alt="DSH 插件"></picture></a>
  <a href="README.en.md"><img src="docs/readme/language-en.svg" alt="English"></a>
</p>

<p align="center">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/readme/dialogue-zh-mobile.webp">
    <img src="docs/readme/dialogue-zh.webp" width="100%" alt="《夜邮》同一格漫画的两种读法。英文原稿 GOOD THING WE HAVE WINGS. 嵌字后为「幸好，咱们还有翅膀。」">
  </picture>
  <br>
  <sub>《夜邮》 · <a href="assets/demo/night-mail.jpg">英文原稿</a> · <a href="docs/reader.webp">中文整页</a> · <a href="docs/compare.webp">对照校译</a></sub>
</p>

## 下载

**[漫画塔 1.3.0][release]** 自带原创短篇《夜邮》，无需 API Key 就能离线试读和改稿。

下表的 **1.3.0 安装包使用基础排字**。`main` 分支的 1.4.0 源码已加入 [收藏级汉化 A](#收藏级汉化-a)。目前可在 Apple 芯片 Mac 上[构建带本地精修组件的桌面版](collection/README.md#开发与打包)。

| 系统 | 选择安装包 |
| :--- | :--- |
| **macOS** | [Apple 芯片 DMG][mac-arm] · [Intel DMG][mac-intel] |
| **Windows x64** | [安装程序][win-setup] · [免安装 ZIP][win-zip] |
| **Linux x64** | [tar.gz · glibc][linux] |

[SHA-256 校验清单][checksums] · [所有版本](https://github.com/qianhaoq/MangaBabel/releases) · [从源码运行](#参与开发)

<details>
<summary><strong>系统提示无法验证发布者？</strong></summary>

macOS 包仅做了本地签名，未经 Apple 开发者签名和公证。Windows 包未签名。请核对下载来源与上方校验清单，只运行可信文件。

Apple 芯片版已在 Mac 上实机运行，Intel 版通过 Rosetta 测试。Windows 和 Linux 包已完成交叉构建与文件检查，尚未在对应系统实机测试。

</details>

## 用《夜邮》试改一句对白

末班渡轮开走了。「那怎么办？」企鹅抬头问。下一格，你会让送信人怎么回答？

1. 在工作台找到 **《夜邮》**，点 **校对译文**。这页附带四句简体中文译文。
2. 在右侧找到第 3 句，把「幸好，咱们还有翅膀。」改成「还好我们有翅膀！」，点 **保存校对**。
3. 按 <kbd>3</kbd> 看嵌字效果，按 <kbd>1</kbd> 看原图，按 <kbd>2</kbd> 回到对照模式。

![《夜邮》校译界面，原稿上标出四处对白，右侧可逐句编辑译文](docs/compare.webp)

<kbd>←</kbd> <kbd>→</kbd> 翻页　·　<kbd>F</kbd> 专注阅读　·　<kbd>Esc</kbd> 退出　·　<kbd>⌘ K</kbd> 或 <kbd>Ctrl K</kbd> 搜索

<details>
<summary><strong>字太挤，或盖住了画面？</strong></summary>

漫画塔会测量原字的大小、行列间距与字重，参考原文横竖方向安排译文。拟声字尽量保留原画，在旁边标注译意。译稿单独保存，校对与精修不会改写书库中的原图。导入时图片可能会缩放并转成 JPEG，请另存原始文件。

在 **校对译文** 中，点对白编号定位原文，拖动文字框或手动换行。点 **横 / 竖** 切换字向。自动修底在复杂网点上可能留下痕迹，可以重新框定文字，或点色块切换黑底、白底和自动修底。

[查看字形、排版与修底原理](docs/artwork.md#对白字形与排版)

</details>

<details>
<summary><strong>想让对白更口语化？看看逐句润色</strong></summary>

[接入模型](#接入模型)后，打开 **校对译文 → 润色本页**，选中要改的句子，点 **生成建议**。下图是本机 Qwen 4 对一份直译稿的修改建议。这里保留了第一句，只勾选后两句。

<p align="center"><img src="docs/readme/suggestions.webp" width="574" alt="润色示例。第 3 句从「我们拥有翅膀，这是一件好事。」改为「还好我们有翅膀。」三条建议中勾选了两条。"></p>

点 **采用** 把勾选的建议放回编辑区，检查后再点 **保存校对**。润色只向文字模型发送作品名、选中的原文和译文，以及匹配的术语。页面图片留在本机。

</details>

## 翻译自己的漫画

1. **加入书架**　点 **添加漫画**，粘贴 [MANGA Plus 章节](https://mangaplus.shueisha.co.jp/viewer/1031311)或作品链接、少年 Jump+ 章节或连载 RSS 链接。也可以拖入 PNG、JPEG、WebP、CBZ 或 ZIP 文件。
2. **选择语言**　[接入模型](#接入模型)后，在工作台选择译文语言。目前界面为简体中文，支持[52 种目标语言及地区变体](server/languages.mjs)，包括简体中文、繁體中文、粵語和法语。
3. **先试一页**　打开 **翻译本页**，或用 **框选补译** 只翻一个气泡。核对人名和招式名，把固定译法加入 **术语库**。
4. **翻译整话**　自动跳过当前语言已有译文的页面。可在 **翻译中心** 查看进度、停止和续译。
5. **导出译稿**　打开阅读器右上角的 **⋯**，导出单语或双语 Markdown，也可以打印译文或存为 PDF。

如果两个译文框明显重叠，**校对译文** 会标出编号。点 **定位** 切换到对应的框，拖动它或重新框定位置，再点 **保存校对**。密集小字、手写字和特殊底纹仍建议对照原图检查。

漫画塔会记住模型、目标语言、翻译风格和阅读进度。各语言的译稿与术语分开保存，切换回来就能接着改。已提交的任务沿用原设置。

<details>
<summary><strong>封面从哪里来？为什么有些链接只能收藏？</strong></summary>

预置的 14 部作品使用集英社公开的日版第 1 卷封面，首次加载后缓存在本机。新链接优先用原站提供的图片，本地导入默认用第一页。缺图时显示书名，可在 **编辑收藏** 中补充封面。[查看工作台](docs/banner.webp)

官方阅读器使用独立的访客会话。能打开哪些章节取决于原站的公开范围、地区和时效。其他网站的链接可先存为书签，再补充有权使用的图片。仓库和安装包均不含出版社的漫画正文或封面。

</details>

## 收藏级汉化 A

**A 按已保存的译文排字。** 它在本机擦除原字、修复网点，再用字体嵌入译文。图像模型只修底，译文由你校对和保存。带精修组件的 1.4 桌面版默认对简体中文、繁体中文和粤语繁体启用 A，可在 **翻译设置 → 收藏级汉化 · A** 关闭。

1. **精修**　打开有字框的已译页，或选 **更多翻译选项 → 精修整话**。整话精修只处理已保存的译稿，无需联网或额外翻译费用。缺少译文的页面仍需先翻译。
2. **检查**　按住空格看原图，点阅读器底部的 **收藏级 A** 看擦字底图。留意小字、人物轮廓和网点。**疑似漏框** 仅供复核，点 **补框** 会新建空白块，需要自行填写。
3. **校对**　修改时显示实时排字，保存后更新成稿。可对单块选择 **保留基础排字**。当某页精修失败时，阅读器自动显示基础排字。
4. **打印**　打印和存为 PDF 默认复用阅读器成稿。如果提示某页未能精修，取消勾选 **使用收藏级 A 成稿** 即可改用基础排字。

网页模式、未附组件的桌面版和其他目标语言使用基础排字。[查看运行条件、限制和验证方法](collection/README.md)

## 跨话翻译与校准

打开作品目录，按话数顺序添加和翻译。阅读器默认把译文排回画面，按住空格查看原图，松开恢复译文。需要校对时再打开右侧编辑栏。

- **⋯ → 作品记忆**　查看场景、角色译名、谁怎么称呼谁，以及线索所在的话数和页码。可核对、忽略或撤销一条用法。修改从当前页起供后续翻译参考，已有译稿保持原样。
- **⋯ → 校准本页位置**　在本机用原字和气泡边界重新检查自动框。手动定位的框保持不变，确认预览后再保存。
- **整话复核**　使用 DeepSeek 单模型翻译整话时，确认窗口会提示额外计费。数字、称呼、否定和术语等有疑问时，每页最多再发一次纯文本请求，优先补译缺句。复核失败时可保留完整初稿。若模型缺少必要内容，任务会暂停并保留已完成页。

只有模型返回相应标注时，才会生成角色线索。跨话记忆需要同一作品、来源、原文和目标语言、服务地址，以及可识别的章节顺序。倒回前文时不会带入后续话的记录。角色身份和语气可能推断有误，请对照原图，尤其是回忆和画外音。

## 接入模型

点左下角的 **配置翻译模型**，从列表选择服务、模型和目标语言，点 **保存偏好**。

- **DeepSeek API**　选 **云端翻译 → DeepSeek**，填入自己的 API Key。客户端预填 `deepseek-flash`，优先从下拉列表选择模型，服务无法列出时也可手填 ID。[查看图像输入说明](https://api-docs.deepseek.com/zh-cn/guides/vision/)
- **其他云端服务**　内置 OpenAI、OpenRouter 和阿里云百炼。百炼可选北京或国际站，请使用对应站点的密钥和模型 ID。
- **自定义 API**　填写兼容 OpenAI Chat Completions 的 HTTPS 基础地址或完整 `/chat/completions` 地址。仅本机回环地址可用 HTTP。服务没有 `/models` 接口时，手动输入模型 ID。
- **本机 Ollama**　在 **本地翻译** 选择已安装的视觉模型。默认模型名为 `qwen4`，服务地址为 `127.0.0.1:11434`。模型权重需自行安装。

启用 **本机二次校对** 后，整页翻译会检查漏掉或合并的对白框，必要时用同一个本地模型放大复核，再结合前页上下文润色。它会增加本机处理时间。云端翻译不会调用这一步。

云端服务按你的账户计费。测试连接也可能收费，识图和翻译分两步时可能产生两次费用。

<details>
<summary><strong>测试连接成功，为什么整页翻译失败？</strong></summary>

测试只发送一句英文。整页翻译还需要模型能读图并返回结构化结果。若模型只能处理文字，可在 **高级设置 → 识图模型** 指定同一服务的视觉模型，或在 **翻译中心 → 快速翻译** 单独翻译文字。

</details>

## DSH 插件

漫画塔与 [DeepSeek Harness][harness] 需要运行在同一台电脑上。在 DSH 的 **插件** 页面输入 npm 包名 `dsh-mangababel` 安装。以后点 **刷新**，打开 `dsh-mangababel`，点 **升级到…** 并确认 **更新**。也可在终端安装到 `web` 配置并启动 DSH。使用其他配置时，将 `web` 换成对应的配置名。

从[离线包][dsh]或源码迁移时，先退出 DSH，在原配置中执行一次下面的命令。pnpm 的新包等待期可能让 `@latest` 选中旧版，先查询 npm 版本号再按该版本安装。

```sh
plugin_version=$(npm view dsh-mangababel@latest version --prefer-online)
dsh plugin --profile web add "dsh-mangababel@${plugin_version:?}" --save-exact
dsh web
```

插件单独发布，书库仍由桌面端管理。

打开漫画塔的 **DSH 插件 → 启用 DSH**。每次启动默认关闭。启用后，可以直接让 DSH 打开已收藏的页面。

> 找到《夜邮》，列出第 1 页的中英对白，在桌面端打开这一页。

打开 **允许调用翻译** 后，可以临时换一种语言。

> 把第三句临时译成法语，保留我的默认语言。

添加收藏、调用翻译和修改偏好分别授权。DSH 的对话模型需单独配置，书名和对白可能进入其上下文。请只在可信配置中启用。[查看 10 个工具、在线安装与卸载方法](plugin/README.md)

## 数据与隐私

- **保存在本机**　书架、页面、译稿、作品记忆和术语保存在本机 SQLite 数据库。加载出版方封面、目录和原站页面需要联网。
- **精修缓存**　`library/editions` 中的成稿、底图和检测数据保存在本机，可能含有漫画内容。SQLite 备份不包含此目录，恢复书库后可以从已保存的原图和译稿重新生成。
- **发送给模型**　云端翻译会将选定的图文、相关术语和本作先前的场景、人物及称呼摘要直接发给你配置的服务。连续翻译还会附上同一次任务前一页末尾的最多三条对白。只想翻一句时，可以框选气泡，缩小发送范围。
- **保管密钥**　API Key 默认仅当次运行有效。系统支持时，勾选 **记住密钥** 可通过 [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) 加密后另存。书架备份和 DSH 工具都不包含密钥。

<details>
<summary><strong>换电脑时，怎样带走书架和译稿？</strong></summary>

1. 在原电脑打开 **使用帮助 → 完整备份**。导出的 SQLite 文件含页面、译稿、作品记忆、术语、收藏、笔记和模型设置，请妥善保管。JSON 导出仅适用于查看和处理文本。
2. 在新电脑完全退出漫画塔。若资料目录中已有 `library` 文件夹，先将它整体移到别处备份。
3. 在资料目录中新建 `library` 文件夹，放入备份文件，改名为 `library.sqlite`。重启漫画塔，按需重新配置密钥。

- **macOS**　`~/Library/Application Support/MangaBabel/`
- **Windows**　`%APPDATA%\MangaBabel\`
- **Linux**　`$XDG_CONFIG_HOME/MangaBabel/`，默认 `~/.config/MangaBabel/`

</details>

## 参与开发

需要 Node.js 24.x（至少 24.13）或 26 及以上版本。

```sh
git clone https://github.com/qianhaoq/MangaBabel.git
cd MangaBabel
npm ci
npm run desktop
```

上述命令启动基础桌面版。要启用 A，请先按[本地运行时说明](collection/README.md#开发与打包)准备组件并设置 `MANGABABEL_COLLECTION_RUNTIME`，再运行 `npm run desktop` 启动。`npm run test:collection` 会在隔离书库中验证精修功能，结束后退出。

[开发、测试与打包](docs/development.md) · [嵌字排版](src/lettering.ts) · [来源与封面](docs/artwork.md#封面来源) · [反馈问题][issues]

反馈翻译或排版问题时，请附系统、客户端版本、模型 ID、目标语言和复现步骤。能用《夜邮》复现的话，告诉我们是哪一句就够了。请勿上传密钥、私人书架或无权公开的漫画页面。

---

客户端和插件采用 [MIT 许可](LICENSE)。[企鹅与《夜邮》](docs/artwork.md)是项目原创插画。[霞鹜文楷](assets/fonts/OFL-WenKai.txt)和[马善政毛笔书法字体](assets/fonts/OFL.txt)采用 SIL OFL 1.1。[第三方许可](THIRD_PARTY_NOTICES.txt)

漫画与商标归各权利人所有。请遵守来源站点条款，仅处理有权使用的内容。漫画塔独立开发，与出版方及模型服务商无隶属关系。

<p align="center"><a href="#readme">↑ 回到顶部</a></p>

[release]: https://github.com/qianhaoq/MangaBabel/releases/tag/v1.3.0
[mac-arm]: https://github.com/qianhaoq/MangaBabel/releases/download/v1.3.0/MangaBabel-1.3.0-mac-arm64.dmg
[mac-intel]: https://github.com/qianhaoq/MangaBabel/releases/download/v1.3.0/MangaBabel-1.3.0-mac-x64.dmg
[win-setup]: https://github.com/qianhaoq/MangaBabel/releases/download/v1.3.0/MangaBabel-1.3.0-win-x64-setup.exe
[win-zip]: https://github.com/qianhaoq/MangaBabel/releases/download/v1.3.0/MangaBabel-1.3.0-win-x64.zip
[linux]: https://github.com/qianhaoq/MangaBabel/releases/download/v1.3.0/MangaBabel-1.3.0-linux-x64.tar.gz
[checksums]: https://github.com/qianhaoq/MangaBabel/releases/download/v1.3.0/SHA256SUMS.txt
[dsh]: https://github.com/qianhaoq/MangaBabel/releases/download/v1.3.0/dsh-mangababel-1.0.0.tgz
[harness]: https://github.com/deepseek-ai/deepseek-harness
[issues]: https://github.com/qianhaoq/MangaBabel/issues

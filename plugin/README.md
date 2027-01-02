# 漫画塔 · MangaBabel for DSH

通过 DeepSeek Harness 使用本机的漫画塔书架和翻译设置。需要同一台电脑上的 [MangaBabel](https://github.com/qianhaoq/MangaBabel) 1.0 和 DSH 0.4 系列。已验证宿主为 `0.4.0-rc.2`，需要 Node.js `^24.22.3 || >=26.13.1`。当前源码声明 `>=0.4.0-rc.2 <0.5.0-0`，不包含 0.5 的预发布版本。

## 安装

在终端安装到 web 配置，随后重启 DSH。使用其他配置时，将 web 换成你的配置名。

从本地归档或源码迁移时，先退出 DSH，在原配置中执行一次下面的命令。pnpm 的新包等待期可能让 `@latest` 选中旧版，先查询 npm 版本号再按该版本安装。

```sh
plugin_version=$(npm view dsh-mangababel@latest version --prefer-online)
dsh plugin --profile web add "dsh-mangababel@${plugin_version:?}" --save-exact
dsh web
```

也可以在 DSH 的 **插件** 页面使用 npm 包名 `dsh-mangababel` 安装。点击 **刷新**，打开 `dsh-mangababel`，点 **升级到…** 并确认 **更新**，即可更新兼容当前宿主的插件。插件独立发版，无需等待桌面端更新。迁移时保留原书库和权限配置。

需要离线安装时，可以[下载插件压缩包](https://github.com/qianhaoq/MangaBabel/releases/download/v1.0.0/dsh-mangababel-1.0.0.tgz)，在下载目录使用 `dsh plugin --profile web add ./dsh-mangababel-1.0.0.tgz`。

打开漫画塔的 **DSH 插件** 面板，开启 **启用 DSH**。书架和对白默认只读。需要时分别开启添加收藏、调用翻译或修改翻译偏好。桌面端保存 API Key，插件无需填写漫画塔的密钥。DSH 自身使用的模型由 DSH 单独配置。

## 可以这样说

- 在漫画塔里找出我收藏的《夜邮》，显示第 1 页的中英对白。
- 把我刚发的 MANGA Plus 章节链接加入漫画塔。
- 这一次把「もうすぐ着くよ」翻译成法语，别改默认语言。
- 今后用繁體中文和我已配置的 DeepSeek 模型翻译漫画，请记住。
- 翻译这部漫画第 2 页，查一下进度，完成后在桌面端打开。

| 工具 | 用法 |
| --- | --- |
| manga_status / manga_options | 查看权限、偏好、已配置模型和可用目标语言代码 |
| manga_library / manga_add | 查询书架，添加 MANGA Plus 或少年 Jump+ 公开链接 |
| manga_page / manga_open | 读取已存双语稿，在桌面端打开指定页 |
| manga_translate_text | 单段英语或日语翻译，最多 1600 字 |
| manga_translate / manga_job | 提交任务和查进度。整话须明确确认，已译页会跳过 |
| manga_preferences | 仅在明确要求记住时，将模型或语言保存到本机 |

模型和语言临时参数为 `provider`、`model`、`visionModel` 和 `target`。目标语言使用 `manga_options` 给出的代码，例如 `zh-Hans`、`zh-Hant`、`en`、`ja`、`fr`。插件无法设置服务地址或读取 API Key。

云端服务可能收费。工具返回的标题、原文和译文可能进入 DSH 模型上下文。不要在不可信的配置中启用。连接记录在当前用户目录下的 `~/.mangababel/dsh.json`，其中有短期令牌，请勿分享。停用或退出后失效，已排队的任务请在翻译中心停止。

## 卸载

在桌面端关闭 DSH 连接，运行 `dsh plugin --profile web remove dsh-mangababel` 后重启 DSH。

## English

The tested host is DSH `0.4.0-rc.2` with Node.js `^24.22.3 || >=26.13.1`. For compatible updates, install from npm, refresh **Plugins** and choose **Update to…**. The plugin ships independently of the desktop app. Install the bundle with the command above, restart the selected DSH profile, then enable DSH in the desktop app on the same machine. The bridge is read-only by default. Grant separate permissions for bookmarks, billable translations and preference changes. Desktop credentials are never passed to the plugin. Titles and dialogue may enter the DSH model context. Use only trusted profiles. See the [English guide](https://github.com/qianhaoq/MangaBabel/blob/main/README.en.md).

MIT · [DeepSeek Harness plugin format](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.zh.md)

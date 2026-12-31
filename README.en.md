<p align="center"><img src="assets/icon.png" width="88" alt="The MangaBabel penguin reading a book"></p>
<h1 align="center">MangaBabel · 漫画塔</h1>
<p align="center">A desktop library for English and Japanese manga. Translate, compare and edit with a model and API key of your choice.</p>
<p align="center"><a href="README.md">中文</a> · <a href="https://github.com/qianhaoq/MangaBabel/releases/latest">Downloads</a> · <a href="plugin/README.md">DSH plugin</a> · <a href="docs/development.md">Development</a></p>

![Night Mail, the original demo story in MangaBabel](docs/banner.webp)

## Get version 1.1.0

| Platform | Download |
| --- | --- |
| macOS | [Apple silicon](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/MangaBabel-1.1.0-mac-arm64.dmg) · [Intel](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/MangaBabel-1.1.0-mac-x64.dmg) |
| Windows x64 | [Installer](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/MangaBabel-1.1.0-win-x64-setup.exe) · [Portable ZIP](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/MangaBabel-1.1.0-win-x64.zip) |
| Linux x64 with glibc | [tar.gz](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/MangaBabel-1.1.0-linux-x64.tar.gz) |
| DeepSeek Harness | [Plugin](https://github.com/qianhaoq/MangaBabel/releases/download/v1.0.0/dsh-mangababel-1.0.0.tgz) |

Check downloads against [SHA256SUMS.txt](https://github.com/qianhaoq/MangaBabel/releases/download/v1.1.0/SHA256SUMS.txt). The macOS bundles are ad hoc signed without Apple notarization. The Windows binaries are unsigned. Your OS may warn that it cannot verify the publisher. Run software only from a source you trust. You can also [build from source](docs/development.md). The Apple silicon build ran natively and the Intel Mac build ran through Rosetta. Windows and Linux packages were cross-built and inspected. They have not been run on their respective systems.

## Try a page

The interface is currently in Simplified Chinese. The app offers [52 target languages and regional variants](server/languages.mjs).

1. Select **对照校译** on the original *Night Mail* story to try the editor offline. It comes with four English lines and an editable Simplified Chinese translation.
2. Use **添加漫画** to add a [MANGA Plus chapter](https://mangaplus.shueisha.co.jp/viewer/1031311), a title URL, a Shonen Jump+ episode or a series RSS feed. You can also import PNG, JPEG, WebP, CBZ or ZIP files. For other sites, bookmark a URL and attach your own pages.
3. Choose **配置翻译模型** at the bottom left. Pick a cloud provider, enter your API key and load the model list or type a model ID. Choose a target language and click **保存偏好** to save. The connection test sends a short example and may incur charges.
4. Translate one page or draw a box around a speech bubble. Review the result, move the overlay and save recurring names to **术语库**. Chapter jobs skip completed pages and can be resumed.
5. Open **对照 → 润色本页** to revise dialogue in context. Expand the list to select lines and click **生成建议**. Compare both drafts with the source, select the suggestions you want, click **采用**, then **保存校对**. This sends the title, selected source and draft lines, and matching glossary entries to the configured text model. Cloud providers may charge for the request.

![A side by side translation of Night Mail](docs/compare.webp)

**Library** — The 14 starter entries use the publisher’s Japanese volume 1 covers to identify the series. They load from Shueisha and are cached on the device. Other links use available art from the source, and imports use the first page. If art is missing, the title appears. Use **编辑收藏** to supply your own cover. No third-party manga pages or covers ship in the repository or installers.

**Home** — The featured panel pairs a book’s cover with a crop of the current reading page from the local cache. It uses a detail of the cover when the book is unopened or the page is unavailable.

**Lettering** — Existing translations use the same layout engine as new pages. It balances lines, chooses vertical type for narrow Chinese or Japanese balloons, and restores paper or screentone behind the text without changing the image. In **对照**, insert a manual line break or switch direction with **横 / 竖**. The swatch cycles through solid dark, solid light and automatic restoration. If overlapping art leaves traces of the original text, adjust the box or choose a solid fill.

**Local preferences** — The app remembers the model, language, tone, reading mode and position. Glossaries and drafts are stored separately for each target. Jobs retain the model and language chosen at submission.

**Reader** — Use `←` and `→` to turn pages. Press `1`, `2` or `3` for the original, comparison or [translated view](docs/reader.webp). Press `F` for focus mode and `Esc` to exit. Search with `⌘ K` or `Ctrl K`. The reader menu exports translated or bilingual Markdown and opens the system print dialog for PDF output.

## Connect a model

- **DeepSeek** starts with `deepseek-flash`. See [DeepSeek image input](https://api-docs.deepseek.com/zh-cn/guides/vision/) for model details.
- **OpenAI, OpenRouter and Alibaba Cloud Model Studio** have built-in endpoints. Use a key and model ID for the selected region.
- **Custom** accepts an OpenAI-compatible Chat Completions endpoint. Enter an HTTPS base URL like `https://example.org/v1` or the full `/chat/completions` URL. Plain HTTP is allowed on loopback only. If the provider does not support `/models`, enter the model ID manually.
- **Ollama** uses `127.0.0.1:11434`. Select a locally installed vision model under **本地翻译**. The default local name is `qwen4`. Model weights are separate.

Page translation needs image input and structured responses. A text-only translator can use a separate vision model from the same service under **高级设置**. This may incur two charges. For text alone, use **翻译中心 → 快速翻译**.

## Use DeepSeek Harness

Install the bundle on the same machine as the desktop app. Substitute your own profile name for `web` if needed.

```sh
dsh plugin --profile web add https://github.com/qianhaoq/MangaBabel/releases/download/v1.0.0/dsh-mangababel-1.0.0.tgz
dsh web
```

In MangaBabel, open **DSH 插件 → 启用 DSH**. The bridge starts disabled. Once enabled, it allows library lookup, reading saved dialogue and opening pages in the app. Adding bookmarks, translating and changing saved preferences have separate switches.

> Find Night Mail, translate its first line into French just this once and keep my default language.

> Remember Traditional Chinese and the DeepSeek model I set up for future translations.

DSH has its own chat model configuration. Returned titles and dialogue may enter its model context. Only enable the plugin in a trusted profile. See the [10 tools and permissions](plugin/README.md).

## Data and backups

Library contents and drafts live in a local SQLite database. Loading covers, feeds and official readers uses the network. Readers use isolated guest sessions and are subject to availability, region and access restrictions. Follow the source terms and only import, translate or share material you have permission to use.

Cloud translation sends selected content and relevant terminology to the provider you choose. Provider fees may apply. Check both the translated text and its placement before relying on a result.

By default, API keys last for the session. With **记住密钥**, the app uses [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) to encrypt them separately where supported. Library backups and DSH tools exclude API keys.

Use **使用帮助 → 完整备份** for a SQLite snapshot with pages, drafts, bookmarks, terminology and model settings. Keep it private. JSON export is for text processing. To restore, quit the app completely, move the existing `library` directory aside and place the snapshot in a new `library` directory as `library.sqlite`. Re-enter credentials if necessary.

| OS | Profile directory |
| --- | --- |
| macOS | `~/Library/Application Support/MangaBabel/` |
| Windows | `%APPDATA%\MangaBabel\` |
| Linux | `$XDG_CONFIG_HOME/MangaBabel/` or `~/.config/MangaBabel/` |

## Development and license

Use Node.js 24.13+ on the 24.x line or Node 26+. Run `npm ci` and `npm run desktop`. See the [build and test guide](docs/development.md).

The app and plugin are [MIT licensed](LICENSE). See [original art](docs/artwork.md), [LXGW WenKai](assets/fonts/OFL-WenKai.txt), [Ma Shan Zheng](assets/fonts/OFL.txt) and [third-party notices](THIRD_PARTY_NOTICES.txt). Manga and trademarks belong to their respective rights holders. This is an independent project unaffiliated with the publishers or model providers.

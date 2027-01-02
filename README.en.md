<h1 id="readme" align="center">
  <img src="docs/readme/cover-en.webp" width="100%" alt="MangaBabel · 漫画塔">
</h1>

<p align="center">
  <strong>Translate manga with your own model. Read the dialogue in the original bubbles.</strong><br>
  MangaBabel is an open-source desktop library and lettering editor for English and Japanese manga.
</p>

<p align="center">
  <a href="#download"><img src="docs/readme/download-en.svg" alt="Download"></a>
  <a href="#dsh-plugin"><picture><source media="(max-width: 360px)" srcset="docs/readme/dsh-small.svg"><img src="docs/readme/dsh-en.svg" alt="DSH plugin"></picture></a>
  <a href="README.md"><img src="docs/readme/language-zh.svg" alt="中文"></a>
</p>

<p align="center">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/readme/dialogue-en-mobile.webp">
    <img src="docs/readme/dialogue-en.webp" width="100%" alt="The same panel from Night Mail with GOOD THING WE HAVE WINGS. lettered in Chinese as 幸好，咱们还有翅膀。">
  </picture>
  <br>
  <sub>Night Mail · <a href="assets/demo/night-mail.jpg">Original page</a> · <a href="docs/reader.webp">Chinese edition</a> · <a href="docs/compare.webp">Editor</a></sub>
</p>

## Download

**[MangaBabel 1.3.0][release]** includes *Night Mail*, a one-page story you can edit offline without an API key. The interface is currently in **Simplified Chinese**. This guide includes the labels you'll see on screen.

**The 1.3.0 installers below use basic lettering.** Source version 1.4.0 on `main` adds [Collection lettering A](#collection-lettering-a). You can [build the desktop app with the local runtime](collection/README.md#开发与打包) on an Apple silicon Mac.

| Platform | Download |
| :--- | :--- |
| **macOS** | [Apple silicon DMG][mac-arm] · [Intel DMG][mac-intel] |
| **Windows x64** | [Installer][win-setup] · [Portable ZIP][win-zip] |
| **Linux x64** | [tar.gz · glibc][linux] |

[SHA-256 checksums][checksums] · [All releases](https://github.com/qianhaoq/MangaBabel/releases) · [Run from source](#development)

<details>
<summary><strong>Why does my computer warn about the publisher?</strong></summary>

The macOS builds use an ad hoc signature and have no Apple Developer ID signature or notarization. The Windows builds are unsigned. Verify the download using the checksums above and only run builds from a source you trust.

The Apple silicon build ran on a Mac natively and the Intel build ran through Rosetta. The Windows and Linux packages were cross-built and inspected. Testing on those operating systems is still pending.

</details>

## Edit one line in Night Mail

The last ferry has left. “Now what?” asks the penguin. Try giving the courier a different reply.

1. Find **夜邮** (*Night Mail*) on the home screen. Click **校对译文** to see the original page alongside four editable Chinese lines.
2. In the right pane, change line 3 to `还好我们有翅膀！` (“Lucky we have wings!”). Click **保存校对** to save.
3. Press <kbd>3</kbd> to see the line in its bubble, <kbd>1</kbd> to view the original, and <kbd>2</kbd> to return to the editor.

![Night Mail open in the desktop editor with numbered balloons on the left and editable translations on the right](docs/compare.webp)

<kbd>←</kbd> <kbd>→</kbd> Turn pages · <kbd>F</kbd> Focus · <kbd>Esc</kbd> Exit · <kbd>⌘ K</kbd> or <kbd>Ctrl K</kbd> Search

<details>
<summary><strong>What if the text is cramped or covers the drawing?</strong></summary>

MangaBabel estimates the size, weight, spacing and direction of the original type. Illustrated sound effects can keep their artwork with small translated notes alongside. Editing and refinement leave the library image intact. Keep the source files too, since import may resize images and encode them as JPEG.

In **校对译文** (Edit), click a line number to find its bubble, move the box or insert a line break. Use **横 / 竖** for horizontal or vertical text. Automatic cleanup can leave marks on complex screentones. Adjust the box or click the swatch to cycle through black, white and automatic backgrounds.

[How lettering and cleanup work](docs/artwork.md#对白字形与排版)

</details>

<details>
<summary><strong>How do I ask a model for a more natural reading?</strong></summary>

[Connect a model](#connect-a-model), then choose **校对译文 → 润色本页** (Polish this page). Pick the lines to revisit and click **生成建议** (Generate suggestions). In this example, a local Qwen 4 model revises a deliberately literal draft. Only the last two suggestions are selected.

<p align="center"><img src="docs/readme/suggestions.webp" width="574" alt="The review dialog shows three proposed edits. The suggestion for line 3 changes a literal translation to 还好我们有翅膀。"></p>

Click **采用** (Apply) to update the draft, review the lettering, then click **保存校对** (Save). Polishing sends the title, selected source and draft lines, and matching glossary entries to the text model. The page image stays on your device.

</details>

## Translate your own manga

1. **Add a title.** Click **添加漫画**. Paste a [MANGA Plus chapter](https://mangaplus.shueisha.co.jp/viewer/1031311) or title URL, a Shonen Jump+ episode link or a series RSS feed. You can also drop PNG, JPEG, WebP, CBZ or ZIP files into the app.
2. **Choose a language.** [Connect a model](#connect-a-model), then choose from [52 target languages and regional variants](server/languages.mjs) on the home screen.
3. **Try one page.** Select **翻译本页** (Translate page) or use **框选补译** to draw a box around one bubble. Check the translation and save recurring names in **术语库** (Glossary).
4. **Translate a chapter.** Click **翻译整话** to translate the remaining pages in your target language. Use **翻译中心** to track, stop or resume a job.
5. **Export your work.** Open the reader’s **⋯** menu to export translated or bilingual Markdown, print the translation or save a PDF.

When translations overlap, **校对译文** highlights the line numbers. Click **定位** (Locate) to jump between the boxes, move or redraw one, then click **保存校对**. Check small text, handwriting and patterned backgrounds against the original.

MangaBabel remembers your model, target language, tone and place in the book. Each target has its own drafts and glossary. Switch back to a language to pick up your edits. Queued jobs keep the settings they started with.

<details>
<summary><strong>Where do covers come from? Why do some links open as bookmarks?</strong></summary>

The 14 starter titles use Japanese volume 1 covers fetched from Shueisha and cached locally. New links use available artwork from the source. Imports use the first page. If no image is available, the title appears instead. Supply your own cover in **编辑收藏** (Edit bookmark). [See the home screen](docs/banner.webp)

Official readers open in an isolated guest session. Access depends on the publisher, region and availability window. For other sites, bookmark the URL and attach pages you have permission to use. The repository and installers contain no publisher covers or manga pages.

</details>

## Collection lettering A

**A typesets the words in your saved draft.** It removes source lettering and repairs screentones locally. The image model repairs the background, and local fonts render the text. Desktop builds of 1.4 with the runtime enable A by default for Simplified Chinese, Traditional Chinese and Cantonese in traditional characters. Turn it off in **翻译设置 → 收藏级汉化 · A** (Translation settings).

1. **Refine.** Open a translated page with text boxes or choose **更多翻译选项 → 精修整话** (More translation options → Refine chapter). This works offline on saved drafts without translation fees. Translate missing pages separately.
2. **Check.** Hold Space for the original. Click **收藏级 A** to inspect the cleaned background, especially small print, outlines and screentones. Review **疑似漏框** (possible missing text). **补框** creates an empty box for you to fill in.
3. **Edit.** Live lettering appears during editing. Save to refresh the rendered page. Choose **保留基础排字** to keep basic lettering on an individual block. If refinement fails, the reader uses basic lettering for that page.
4. **Print.** Printing and Save as PDF use the same rendered pages by default. If a page fails, uncheck **使用收藏级 A 成稿** to print with basic lettering.

Web mode, desktop builds without the runtime and other languages use basic lettering. [Requirements, limits and verification](collection/README.md)

## Read across chapters

Add chapters from the same title in order. The reader shows translations on the page. Hold Space for a quick look at the original.

- **⋯ → 作品记忆** (Story memory) shows scene notes, names, forms of address and the pages they came from. Confirm, ignore or undo a choice for future translations. Existing pages keep their wording.
- **⋯ → 校准本页位置** (Recalibrate) checks automatic boxes against the original lettering on your device. Review the changes before saving. Manually placed boxes stay fixed.
- For chapter jobs with a single DeepSeek model, the confirmation dialog explains the cost of up to one extra text call per flagged page. Missing lines take priority over checking numbers, names and negation. A failed review keeps a complete first draft. An incomplete result stops the job and preserves completed pages.

Character notes depend on model output. Cross-chapter context requires a matching series, platform, language pair and provider endpoint with numbered chapters. Later chapters are excluded when translating earlier pages. Check speaker guesses carefully during flashbacks or off-panel dialogue.

## Connect a model

Click **配置翻译模型** at the bottom left. Choose a provider, model and target language. Click **保存偏好** (Save preferences).

- **DeepSeek API** — Select **云端翻译 → DeepSeek** and enter your API key. The app suggests `deepseek-flash`. Load the model list or enter an ID available to your account. [Check image input support](https://api-docs.deepseek.com/guides/vision/)
- **Other cloud providers** — Presets include OpenAI, OpenRouter and Alibaba Cloud Model Studio. For Model Studio, choose the Beijing or international endpoint and use the matching API key.
- **Custom API** — Enter an OpenAI-compatible Chat Completions base URL or the full `/chat/completions` URL. HTTPS is required except on loopback. Enter the model ID manually if the service lacks a `/models` endpoint.
- **Local Ollama** — Under **本地翻译**, select an installed vision model. The app defaults to `qwen4` at `127.0.0.1:11434`. Install model weights separately.

With **本机二次校对** (Local review) on, MangaBabel checks for skipped or merged bubbles during full-page translation. When needed, the same local model rereads enlarged crops before polishing the dialogue with context from the previous page. This takes extra time on your device. Cloud translation skips this step.

Your provider may charge for cloud requests, including connection tests. Separate vision and translation steps can incur two charges.

<details>
<summary><strong>The connection test passed. Why can't I translate a page?</strong></summary>

The test sends one English sentence. Pages require image input and structured output. Pair a text model with a vision model from the same provider under **高级设置 → 识图模型**, or use **翻译中心 → 快速翻译** for text alone.

</details>

## DSH plugin

On the computer running both MangaBabel and [DeepSeek Harness][harness], install `dsh-mangababel` from npm in **Plugins**. Refresh the list and choose **Update to…** to confirm a compatible update. This plugin ships independently of the desktop app. To install from the terminal, use the commands below. Replace `web` with your profile name if needed.

For an [offline archive][dsh] or local checkout, close DSH and run these commands once in the same profile. They look up the exact npm version first because pnpm can resolve `@latest` to an older release during its waiting period.

```sh
plugin_version=$(npm view dsh-mangababel@latest version --prefer-online)
dsh plugin --profile web add "dsh-mangababel@${plugin_version:?}" --save-exact
dsh web
```

Open **DSH 插件 → 启用 DSH** in MangaBabel. The connection starts disabled each session. Once enabled, try asking DSH to open a saved page.

> Find 夜邮 in my MangaBabel library, show me the English and Chinese dialogue on page 1, and open that page in the desktop app.

Enable **允许调用翻译** (Allow translation) to try a one-off request.

> Translate the third line into French just this once. Keep my default language.

Adding books, calling the translator and changing saved preferences each have their own permission. DSH uses a separately configured chat model. Titles and dialogue may enter its context, so use a trusted profile. [All 10 tools, remote installation and removal](plugin/README.md)

## Data and privacy

- **On your device** — The library, pages, drafts, story memory and glossary live in a local SQLite database. Accessing publisher covers, catalogs and online readers requires a network connection.
- **Rendered pages** — `library/editions` stores local images, cleaned backgrounds and detection data. These may contain manga content. SQLite backups exclude this cache. Restoring the library lets you regenerate it from saved pages and drafts.
- **Shared with a model** — Cloud translation sends selected images, text, terms and prior scene and character notes for this series directly to your provider. A chapter job can include up to three lines from the preceding page of that job. Select a bubble to limit the image area sent.
- **API keys** — A key lasts for the current session by default. On supported systems, **记住密钥** (Remember key) saves it separately using [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage). Library backups and DSH tools exclude API keys.

<details>
<summary><strong>How do I move my library to another computer?</strong></summary>

1. On the original computer, choose **使用帮助 → 完整备份** (Full backup). Keep the SQLite file private. It contains pages, drafts, story memory, terms, bookmarks, notes and model settings. JSON export is for working with text only.
2. Fully quit MangaBabel on the new computer. Move any existing `library` folder out of the data directory and keep it as a backup.
3. Create a new `library` folder in the data directory. Copy your backup into it as `library.sqlite`. Restart the app and re-enter your keys as needed.

- **macOS** — `~/Library/Application Support/MangaBabel/`
- **Windows** — `%APPDATA%\MangaBabel\`
- **Linux** — `$XDG_CONFIG_HOME/MangaBabel/` or `~/.config/MangaBabel/` by default

</details>

## Development

Use Node.js 24.x starting at 24.13, or Node.js 26 and newer.

```sh
git clone https://github.com/qianhaoq/MangaBabel.git
cd MangaBabel
npm ci
npm run desktop
```

These commands start a basic desktop build. To use A, [stage the local runtime](collection/README.md#开发与打包), set `MANGABABEL_COLLECTION_RUNTIME` and launch with `npm run desktop`. Run `npm run test:collection` separately to verify the setup in an isolated library.

[Development, tests and packaging](docs/development.md) · [Lettering engine](src/lettering.ts) · [Cover sources](docs/artwork.md#封面来源) · [Report an issue][issues]

For a translation or layout issue, include your OS, app version, model ID, target language and steps to reproduce it. If it happens in *Night Mail*, a line number helps. Please leave out API keys, private library data and pages you cannot share publicly.

---

The desktop app and plugin use the [MIT license](LICENSE). The [penguin and Night Mail](docs/artwork.md) were created for MangaBabel. [LXGW WenKai](assets/fonts/OFL-WenKai.txt) and [Ma Shan Zheng](assets/fonts/OFL.txt) use the SIL Open Font License 1.1. [Third-party notices](THIRD_PARTY_NOTICES.txt)

Manga and trademarks belong to their respective owners. Follow source site terms and use only material you have permission to process. MangaBabel is independent of publishers and model providers.

<p align="center"><a href="#readme">↑ Back to top</a></p>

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

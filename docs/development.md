# Development and release checks

Use Node.js 24.13+ on the 24.x line or Node 26+. The desktop client uses Electron, React, TypeScript, SQLite and sharp. The repository includes the icon resources and the demo. All commands run from the repository root.

## Start

```sh
git clone https://github.com/qianhaoq/MangaBabel.git
cd MangaBabel
npm ci
npm run desktop
```

This starts the basic desktop app. Electron can download its binary on first use. To prepare it in advance, run `node_modules/.bin/install-electron` after `npm ci` on macOS. For Collection A, follow the [Apple silicon runtime setup](../collection/README.md#开发与打包). Set `MANGABABEL_COLLECTION_RUNTIME` to the staged directory before starting Electron. The web server uses basic lettering.

To run with a fresh isolated desktop profile in a POSIX shell, use `MANGABABEL_HOME="$(mktemp -d)" npm run desktop`. Close other instances before starting a new desktop instance. Set `MANGABABEL_EMPTY=1` on first launch to skip the demo. `MANGABABEL_OFFLINE=1` disables automatic publisher cover downloads. It does not block user-initiated network requests.

For web UI development, run `npm run dev`. For the prebuilt UI, run `npm run build` and `npm start`. The development server binds to loopback on port 4317 and uses `data/` in the checkout. Override with `PORT` and `MANGABABEL_DATA`. Keep that server private. Web mode lacks desktop credential storage and uses Chrome to open supported official viewers. Set `CHROME_PATH` to a Chrome executable if necessary. The desktop app includes its own browser.

## Tests

| Command | Coverage and requirements |
| --- | --- |
| `npm run check` | TypeScript and formatting |
| `npm test` | Local libraries, terms, cover changes, target isolation, queue, dialogue polishing with response ID validation, line breaking, synthetic restoration fixtures, simulated API responses, guest links, credentials and DSH permissions |
| `npm run test:e2e` | Chrome desktop and touch layouts, cover framing, zoom, selective polishing, CBZ import, editing, backup and print. Requires Chrome or `CHROME_PATH` |
| `npm run test:desktop` | A visible desktop session using a fresh profile and a test model server, followed by a restart. Set `MANGABABEL_EXE` to run against a packaged executable |
| `npm run test:collection` | Synthetic raster tests and a temporary desktop library. Covers concurrent requests, a damaged manifest and background, saved edits, stale pages and deletion. Requires the staged runtime or a packaged executable with the runtime |
| `npm run test:local` | Live dialogue polishing and English and Japanese translation using an installed Ollama vision model named `qwen4` |
| `npm run test:dsh -- --offline` | Packs and installs the plugin in a temporary DSH profile, checks all ten tools and denied writes, translates a line with the offline fixture, verifies preferences and uninstalls the plugin |

### DSH compatibility

Use Node.js 24.24.0 and pnpm 11.28.5 for the plugin checks. The CLI path is explicit so another installation on PATH cannot change the result. From the repository root, prepare the pinned host once.

```sh
npm install --prefix .cache/dsh --ignore-scripts --no-audit --no-fund @deepseek-ai/dsh@0.4.0-rc.2
export DSH_BIN="$PWD/.cache/dsh/node_modules/.bin/dsh"
npm run test:dsh -- --offline
```

The offline run starts a temporary loopback model and verifies the translation request. Omit `--offline` to exercise the locally installed Ollama model. The CLI must report the SDK version pinned in `plugin/package.json`. By default the test uses the path returned by `npm pack --json`. Set `DSH_PACKAGE` to an exact archive path to replay a release. PRs and manual runs also use a read-only workflow with an isolated npm host. Its `test:dsh-compat` step requires the selected version, package and receipt path, with only loopback networking. Review the workflow summary and JSON artifact before expanding the range.

### Desktop checks

For a local Collection A build, run the following in a macOS arm64 checkout after staging the interpreter, packages and pinned assets. Keep this terminal's environment separate from basic builds.

```sh
export MANGABABEL_COLLECTION_RUNTIME="$PWD/build/collection-runtime"
npm run test:collection
npm run pack
MANGABABEL_EXE="$PWD/release/mac-arm64/MangaBabel.app/Contents/MacOS/MangaBabel" node --test tests/collection.native.mjs
```

Check that a saved Chinese draft uses A by default, that holding Space shows the source, and that editing and saving invalidate the previous rendered page. Try a basic build with the variable unset. Both builds must open the same library. Use copies of a test profile for these checks. SQLite backups omit the rebuildable `library/editions` directory, which can contain page images.

The desktop test uses a session-only test credential by default. Set `MANGABABEL_TEST_VAULT=1` to test OS-backed storage with a temporary credential. The OS may present a native prompt. DSH tests accept `DSH_BIN` for a CLI executable and `DSH_PACKAGE` for a specific bundle path or release URL. No paid model key is needed for this suite.

For a slower machine or an Intel build under Rosetta, set `MANGABABEL_SLOW_TEST=1` to extend the desktop timeouts. To test the complete desktop and plugin flow on a Mac, install a local Ollama model named `qwen4:latest` and point the DSH test at the packaged executable. The test configures the local Chat Completions endpoint through the UI, installs the plugin into a new profile, translates *Night Mail* into French, checks the original Chinese draft and restarts the app. It never reads the regular DSH profile.

```sh
MANGABABEL_EXE="$PWD/release/mac-arm64/MangaBabel.app/Contents/MacOS/MangaBabel" npm run test:dsh
```

## Structure

- [desktop](../desktop) starts an isolated guest reader and a sandboxed client connected to a random loopback port. Credentials use a separate OS-backed vault. The guest session has no access to the library.
- [server](../server) contains source adapters, the SQLite schema, the translation queue and the optional DSH bridge. Each draft is keyed by book, page and language. The `zh` property in a dialogue block contains the translation for the draft’s actual target language.
- [src](../src) renders the library, reader, translation editor, glossary and preferences.
- [collection](../collection) cleans and typesets saved pages. [The compositor](../server/collection.mjs) coordinates the offscreen plate and worker. Bump `collectionRevision` when changing pixel output, fonts, geometry or mask handling.
- [plugin](../plugin) contains the DeepSeek Harness bundle. A transient file at `~/.mangababel/dsh.json` authenticates the local session. Never share this file. API keys belong in desktop settings.

## Build

```sh
npm run build
npm run plugin:pack
npm run pack
```

For native builds use `npm run dist:mac`, `npm run dist:win` or `npm run dist:linux` on the target system. To reproduce the cross-builds from an Apple silicon Mac, build the UI first and run the following commands.

With `MANGABABEL_COLLECTION_RUNTIME` set, direct builds check the macOS arm64 target, staged manifest and asset hashes. Unset it for other targets. The cross-build helper removes it automatically for unsupported targets. A packaged app only reads its own resources. Keep weights and interpreters out of Git. Check their redistribution terms, notices, signing and notarization before distributing a build that includes them.

```sh
npm run build
npm run cross -- darwin x64 dmg
npm run cross -- win32 x64 nsis zip
npm run cross -- linux x64 tar.gz
```

The cross-build helper installs the target platform’s native dependencies in an isolated directory before packaging. Native binaries and the plugin appear in `release/`. Platform tools and network access for Electron downloads may be required. Use `npm run notices` after updating production dependencies. Regenerate platform icons with `npm run icons` on macOS.

Before a release, build from a clean checkout, inspect the packaged file lists and verify the native sharp module for each OS. Test the desktop binary with a temporary profile. Check all release hashes against the uploaded assets. Keep credentials, personal screenshots, publisher images, page data and database snapshots out of source control and release archives.

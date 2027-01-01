# 收藏级汉化 A

桌面版会在保存中文译稿后用本地引擎排版。它也能单独处理整话的既有译稿。底图模型只接收图像和蒙版，中文来自当前版本的译稿，由本机字体排印。译文内容、顺序、人工调整的框与原图仍保存在原书库。

## 阅读与校对

- 在「翻译设置」切换「收藏级汉化 · A」。安装运行时的桌面版默认开启，支持简体中文、繁体中文、粤语繁体。其他目标语言沿用基础排字。
- 打开已译页会按需精修。也可以选择「更多翻译选项 → 精修整话」。只读取已有中文稿和图像，仍在本机检测文字区域。不会重新 OCR、翻译、下载原图或产生翻译费用。没有可排文字的页沿用原图。
- 中文阅读下点击「收藏级 A」检查擦字底图，再点「返回成稿」。按住空格临时看原图。打印及存为 PDF 默认复用同一图层，可以改为基础排字。
- 在「校对译文」中拖框、改字或选择「保留基础排字」。编辑中显示实时排字，保存后才会重做成稿。锁定会保留该块的基础位置与风格。手选黑底或白底后，精修会保留该实底，选择「恢复自动修底」可解除。旧稿仅有实底样式的旁白仍可能恢复延伸到框内的彩边，若要固定外观，可重新选择实底或锁定该块。
- 请放大查看人物轮廓、网点、反白字和小字号。补绘只能推测被原字遮挡的线条。保留原笔触的拟声词会加旁注，遇到有角度的锁定字幕也会避让。若没有安全位置，该页回退到基础排字。
- 「疑似漏框」仅标识待检查区域。「补框」建立空白块，需填写原文和译文。提示可能误报漏报，完全没有可排文字的页不运行这项检查。
- 本地精修和翻译是两个步骤。重新翻译、框选补译及润色仍遵循服务商设置。精修失败时阅读器退回基础排字，打印会在失败时明确提示。

## 开发与打包

项目不包含第三方模型、独立解释器、出版社漫画正文或用户书库。当前验证过的本地运行时为 Apple Silicon、可重定位的 CPython 3.12、Node.js 26 和锁定版本的依赖。其它平台及未附加运行时的包可用基础排字。不要将 macOS arm64 的解释器复制到其他目标平台。

将有权使用的资源放在一个单独目录，文件名和 SHA-256 必须匹配 [assets.lock.json](assets.lock.json)。模型的来源和授权应分别核查。仅从受信且已授权的来源接收 TorchScript。`scripts/stage-collection.py` 只使用本机已有的文件。

| 文件名 | 作用与出处 |
| --- | --- |
| `ctd.onnx` | Comic Text Detector 的 [ONNX 模型](https://github.com/zyddnys/manga-image-translator/releases/download/beta-0.3/comictextdetector.pt.onnx)，为文字分割提供候选。 |
| `anime-manga-big-lama.pt` | [Anime-Manga Inpainting](https://github.com/Sanster/models/releases/download/AnimeMangaInpainting/anime-manga-big-lama.pt)，用于局部背景修复。 |
| `NotoSansSC-VF.ttf` / `NotoSerifSC-VF.ttf` | [Noto CJK](https://github.com/notofonts/noto-cjk) 的简体中文子集可变字体。 |
| `LXGWWenKai-Medium.woff2` | 本仓库 `assets/fonts` 下的霞鹜文楷。 |

在仓库根目录使用独立环境。`PYTHON` 指向可重定位的 macOS arm64 解释器，`WEIGHTS` 指向上述文件的目录。输出目录必须是新路径。

```sh
npm ci
"$PYTHON" -m venv build/press-venv
build/press-venv/bin/python -m pip install -r collection/requirements.txt
build/press-venv/bin/python scripts/stage-collection.py "$WEIGHTS" build/collection-runtime
export MANGABABEL_COLLECTION_RUNTIME="$PWD/build/collection-runtime"
npm run test:collection
npm run pack
```

设置这个环境变量后，开发版桌面客户端会检查平台、解释器和依赖清单。直接打包会校验 macOS arm64 目标和资源哈希，失败时中止。需要基础版时先运行 `unset MANGABABEL_COLLECTION_RUNTIME`。跨平台脚本会对其他目标去掉该变量。成品仅从自身 Resources 目录加载，无须在用户机器上安装 Python 或设置环境变量。此构建流程用于本地验证，公开分发前须另核权重与运行时授权、第三方声明、签名和公证。

## 运行时约定

1. `server/jobs.mjs` 在翻译或校对保存后取得页面版本。`edition` 路径单独处理已保存页。每个请求绑定书、页码、语言、原图、译稿、版本和渲染修订号。同键合并，串行调用印刷面与工作进程。
2. `desktop/plate.cjs` 和 `src/plate.tsx` 在私有离屏窗口按原尺寸稳定捕获原图、基础成稿、底图和透明字层。`printSurface.ts` 在图像证据充分时临时识别浅色标题、封闭小气泡或成组斜排面板，人工指示优先。`lettering.ts` 避让气泡和分格。前端按非空白字符比对排版与译稿，手动断行保留。
3. `worker.py` 仅通过标准输入接收临时目录名，子进程不继承 API 密钥。`cleanroom.py`、`align.py` 处理纸面残笔、边线和列尾。`segments.py` 结合全页和局部概率，在原尺寸分离笔画、白边及注音。`paper.py` 先检查纸张、渐变和周期纹理，复杂区域交给局部补绘。`commit.py` 限制实际写回，`typefit.py` 在独立透明层上排字。`coverage_check.py` 输出疑似漏框位置。
4. 成品通过图层尺寸、译稿字序、重组、编辑范围和保护区检查后才发布。校验约束的是本地修补相对本轮排印层的变化，无法判断原识别框、译意或图像推断是否正确。单图上限 850 万像素、最长边 5200 像素、最多 100 个可排印块。超限、缺资源或校验失败回退。分辨率极低、上色复杂、无明确框、手写音效与遮挡严重的页面要复看。
5. `library/editions` 是可重建缓存，含成稿、底图、几何元数据及临时检测数据。SQLite 备份含书库原图与译稿，不含精修缓存。保存新稿并成功渲染后，当前渲染修订号下仅保留该页该语言的最新结果。旧修订号的缓存可能继续占用磁盘，可在程序退出后单独移走。桌面启动会清理上次中断的临时图层。删书先清除各修订号的对应缓存，遇到清理错误会保留书库记录，排除目录问题后可重试。修改字体、渲染或图像算法后需更新 `collectionRevision`。
6. 小气泡修底在灰阶狭缝两侧检查连通纸面，重新容纳的区域必须是白色。竖排长音按连续的墨线列判断，接触分格线、邻字或缺少分割证据时保留。疑似漏框要求字形和文本行同时支持，并在稀疏或紧凑区域检查独立笔画。它可能忽略小标牌、单字或相连的文字。
7. `npm test` 覆盖关停、队列、保存、人工锁定、基本断行和位置规则。`npm run test:collection` 用合成的不同尺寸笔画、手稿和隔离书库实测原生服务。可用 `MANGABABEL_EXE` 指向本机已打包的可执行文件。还需运行 `npm run check`、`npm run test:e2e`、`npm run test:desktop`。

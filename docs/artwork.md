# 漫画塔的企鹅、分镜与嵌字

<p align="center"><img src="../assets/art/penguin.webp" width="175" alt="抱着一本书的灰蓝色小企鹅"></p>

小企鹅抱着一本摊开的书，红书签垂在书脊旁。这一点朱红也用在书签、主按钮和页眉的印章上。标题和正文保持为可选文字，方便不同屏幕缩放。

| 用途 | 文件 |
| --- | --- |
| 透明底企鹅原图 | [resources/mangababel.png](../resources/mangababel.png) |
| 桌面图标与侧栏 | [图标底图](../resources/icon-template.svg)、[桌面图标](../assets/icon.png)、[侧栏小图](../assets/art/penguin.webp) |
| 《夜邮》首页分镜 | [横幅截图](banner.webp) |
| 早期美术存档 | [飞行场景](art/sky.webp)、[山水](art/river.webp) |
| 宣纸纹理 | [assets/art/paper.svg](../assets/art/paper.svg) |
| 《夜邮》英文原页 | [assets/demo/night-mail.jpg](../assets/demo/night-mail.jpg) |

![夜邮的首页分镜](banner.webp)

首页横幅用斜线划分书名、黑白分镜和完整封面。分镜取自读者正在看的本机缓存页，未开始阅读时取自封面。右侧的网点颜色在本机从封面取样。两张早期插画保留在文档里，已移出客户端。

企鹅、山水和《夜邮》是使用 OpenAI 图像生成工具为漫画塔创作的插画，随项目以 MIT 许可提供。`npm run icons` 从透明原图生成图标资源，生成 macOS 的 ICNS 需要在 Mac 上运行。书法字体 [Ma Shan Zheng](https://github.com/google/fonts/tree/main/ofl/mashanzheng) 随附 [SIL OFL 1.1 许可](../assets/fonts/OFL.txt)。

## README 的分镜

[中文刊头](readme/cover-zh.webp)和[英文刊头](readme/cover-en.webp)沿用读书企鹅与《夜邮》最后一格的飞行场景。[对白对照](readme/dialogue-zh.webp)取自同一页的第三句，左边是英文原稿，右边是客户端[中文阅读界面](reader.webp)里的实际嵌字。窄屏使用[上下排列的版本](readme/dialogue-zh-mobile.webp)。

[润色示例](readme/suggestions.webp)来自单独的测试书架。先把前三句手动改成直译稿，再由本机 Qwen 4 提出修改建议。内置的四句中文译文见[示例数据](../server/store.mjs)。

## 对白字形与排版

中文对白使用 [霞鹜文楷 Medium 1.530](https://github.com/lxgw/LxgwWenKai/releases/tag/v1.530)。用 FontTools 将官方字体转换为 WOFF2，作为应用内网页字体加载，附带 [SIL OFL 1.1 与字体名称许可](../assets/fonts/OFL-WenKai.txt)。

[排版器](../src/lettering.ts)按文字框的长宽、词组和标点选择字号、行数和字向。手动换行优先。[修底](../src/retouch.ts)仅在阅读和打印时绘制临时像素层，原图与保存的坐标不变。自动处理不适合所有复杂背景，对照栏可重新框定或选用纯色底。

## 封面来源

预置的 14 部作品按[目录](../server/catalog.mjs)中的作品标识从[集英社](https://www.shonenjump.com/j/comics/)获取日版第 1 卷封面。[封面加载器](../server/covers.mjs)仅接受目录内的作品标识，首次成功后在本机缓存。原站缺图时显示文字提示。可在编辑收藏时导入自己的封面。

本仓库的界面截图仅使用原创示例。出版社的漫画、图像和商标归各自权利人所有，项目许可不涉及这些内容。

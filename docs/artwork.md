# 漫画塔的企鹅与山水

<p align="center"><img src="../assets/art/penguin.webp" width="175" alt="抱着一本书的灰蓝色小企鹅"></p>

小企鹅抱着一本摊开的书，红书签垂在书脊旁。这一点朱红也用在书签、主按钮和页眉的印章上。标题和正文保持为可选文字，方便不同屏幕缩放。

| 用途 | 文件 |
| --- | --- |
| 透明底企鹅原图 | [resources/mangababel.png](../resources/mangababel.png) |
| 桌面图标与侧栏 | [图标底图](../resources/icon-template.svg)、[桌面图标](../assets/icon.png)、[侧栏小图](../assets/art/penguin.webp) |
| 《夜邮》横幅 | [assets/art/sky.webp](../assets/art/sky.webp) |
| 最近阅读的水墨背景 | [assets/art/river.webp](../assets/art/river.webp) |
| 宣纸纹理 | [assets/art/paper.svg](../assets/art/paper.svg) |
| 《夜邮》英文原页 | [assets/demo/night-mail.jpg](../assets/demo/night-mail.jpg) |

![山水与塔](../assets/art/river.webp)

企鹅、山水和《夜邮》是使用 OpenAI 图像生成工具为漫画塔创作的插画，随项目以 MIT 许可提供。`npm run icons` 从透明原图生成图标资源，生成 macOS 的 ICNS 需要在 Mac 上运行。书法字体 [Ma Shan Zheng](https://github.com/google/fonts/tree/main/ofl/mashanzheng) 随附 [SIL OFL 1.1 许可](../assets/fonts/OFL.txt)。

## 封面来源

预置的 14 部作品按[目录](../server/catalog.mjs)中的作品标识从[集英社](https://www.shonenjump.com/j/comics/)获取日版第 1 卷封面。[封面加载器](../server/covers.mjs)仅接受目录内的作品标识，首次成功后在本机缓存。原站缺图时显示文字提示。可在编辑收藏时导入自己的封面。

本仓库的界面截图仅使用原创示例。出版社的漫画、图像和商标归各自权利人所有，项目许可不涉及这些内容。

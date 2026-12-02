# Paperbook Studio · 动态立体纸书制片工具

把一个故事做成会翻页、场景会立起、角色会表演的纸书。独立命令行工具负责搭台、配音、按帧对时、渲染与返修。仓库根目录的 Skill 让 Cola 等 Agent 学会调用它。

## 把这句话发给 Cola

> 帮我安装这个动态立体纸书创作工具 https://github.com/guorongtang/paperbook-studio

下一轮可以直接说「打开《国王说，要有耐心》的中文正片」「把这篇故事做成中文立体纸书，有音乐和动作音效」或「定位 2 分 43 秒的画稿，改完给我看这段」。第一次播放按需下载并校验文件。

## 看成片

| 作品 | 中文 | English | 可编辑工程 |
| --- | --- | --- | --- |
| 《国王说，要有耐心》 | [5 分钟正片](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/patience-zh.mp4) · [25 秒节选](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/patience-preview.mp4) | [5-minute feature](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/patience-en.mp4) | [工程包](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/patience-project.tar.gz) |
| 《写给等我的》 · The Last Letter | [水獭邮差原创短片](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/river-post-v1-zh.mp4) | [English film](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/river-post-v1-en.mp4) | [工程包](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/river-post-project.tar.gz) · [分镜与音轨](examples/river-post/book.json) |

![Patience, Link — a paper glider crossing the pop-up castle](examples/patience/cover.jpg)

## 独立运行

Node.js 22+。首次渲染需要 Chrome 或 Chromium，以及 PATH 中的 FFmpeg、ffprobe。工程包解压使用 tar。打开已发布的成片只需 Node 与系统播放器。非标准浏览器路径可通过 PAPERBOOK_CHROME 指定，下载缓存可用 PAPERBOOK_CACHE 指定。

```sh
git clone https://github.com/guorongtang/paperbook-studio
cd paperbook-studio
node scripts/paperbook.mjs example patience --kind zh --open
node scripts/paperbook.mjs setup
node scripts/paperbook.mjs doctor
node scripts/paperbook.mjs example river-post --kind project --out my-book
node scripts/paperbook.mjs render --project my-book --lang zh --width 960 --out first-cut.mp4 --deep
node scripts/paperbook.mjs play --file first-cut.mp4
```

用新故事时，从一页一段的文稿建立底稿，或把完整的角色、画稿、动作事件和分轨写入工程规格。Agent 可以调用当前环境的生图工具准备整姿画稿，也可以使用你提供的素材。新录音使用 ListenHub Seed Audio 1.5，优先读取环境变量 LISTENHUB_API_KEY，也支持 ListenHub CLI 已保存的 OpenAPI 配置（listenhub openapi config set-key）。已录好的案例可以离线重渲。中文和英文各有表演时间线。

```sh
node scripts/paperbook.mjs new --story story.txt --out new-book --lang zh
node scripts/paperbook.mjs record --project new-book --lang zh
node scripts/paperbook.mjs render --project new-book --lang zh --out story.mp4
node scripts/paperbook.mjs example patience --kind project --out my-patience
node scripts/paperbook.mjs inspect --project my-patience --lang zh --at 02:43
node scripts/paperbook.mjs render --project my-patience --from 04:43 --to 04:45 --out landing.mp4 --deep
```

程序输出 JSON，错误使用非零退出码。使用 help 查看所有命令。工程格式、换稿和口型说明见[格式参考](references/project.md)。声音制作和逐帧复核见[导演手册](references/directing.md)。技能入口见 [SKILL.md](SKILL.md)。

## Credits

Papercraft and Papertrails by Shikhar provide the paper materials and mechanisms. Three.js provides the scene runtime. The original otter film uses newly illustrated full-pose cutouts and independently recorded Mandarin and English performances. The Zelda fan film features Nintendo characters. Licensing and attribution details are in [NOTICE.md](NOTICE.md).

# Paperbook Studio · 动态立体纸书制片工具

把一个故事做成会翻页、场景会立起、角色会表演的纸书。独立命令行工具负责搭台、配音、按帧对时、渲染与返修。仓库根目录的 Skill 让 Cola 等 Agent 学会调用它。

## 把这句话发给 Cola

> 帮我安装这个动态立体纸书创作工具 https://github.com/guorongtang/paperbook-studio

下一轮可以直接说「打开《国王说，要有耐心》的中文正片」「把这篇故事做成中文立体纸书，有音乐和动作音效」或「定位 2 分 43 秒的画稿，改完给我看这段」。第一次播放按需下载并校验文件。

## 《小王子·寄给明天的星光》

木梯在点灯人脚下断了。小王子扶住梯脚，点灯人重新爬上去，划亮最后一根火柴。这部取材自圣埃克苏佩里《小王子》的短片由 Cola Auto 使用通用纸书舞台制作，经校片后导出。[中文正片 · 55 秒 · 1080p，含声音和中文字幕](https://github.com/guorongtang/paperbook-studio/releases/download/v1.4.0/starlight-zh.mp4)

<img src="examples/starlight/page-turn-and-lamplight.gif" width="640" alt="书页绕脊翻过，柏树和人物从新页立起。点灯人从低处踩上高一格，镜头推近到火柴，灯亮后拉开。">

## 《国王说，要有耐心》

五分钟正片使用定制舞台和逐镜调度。配套的 35.6 秒双页工程把「城堡撑伞、收景翻页、过桥」做成了通用 `book` 格式。可以换整姿、改台词、选横竖构图，画稿和录音来自同一部同人片。[通用版横屏样片](https://github.com/guorongtang/paperbook-studio/releases/download/v1.2.0/patience-spread-zh-wide.mp4) · [通用版竖屏样片](https://github.com/guorongtang/paperbook-studio/releases/download/v1.2.0/patience-spread-zh-portrait.mp4) · [构图与音轨规格](examples/patience/spread.json)

[中文正片 · 5 分钟](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/patience-zh.mp4) · [English feature · 5 minutes](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/patience-en.mp4) · [中文节选 · 25 秒](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/patience-preview.mp4) · [可编辑工程](https://github.com/guorongtang/paperbook-studio/releases/download/v1.0.0/patience-project.tar.gz)

<img src="examples/patience/glider-page-turn.gif" width="960" alt="林克和塞尔达在城堡里撑开滑翔伞。纸书翻页，桥从纸面立起，两人从桥前飞过。">

## 在 Cola 制作一部新纸书

有 `gen_audio` 的 Cola 可以用 Seed Audio 1.5 录角色表演、按参考视频配声、给视频配另一种语言的声音或分离已有音轨。工具会把当前一步的参数交给 Cola，通过任务号恢复进度。原生能力随宿主版本和账号开放。[Cola 接入进度](https://github.com/marswaveai/cola/pull/7058) · [原生录音用法](references/cola-audio.md)

把一页一段的文字交给 Cola，指定「先中文，人物动作使用整姿画稿，拟音对准接触帧」。默认生成 16:9 横屏。需要竖屏或 4:5 时，在创建或导出时指定画幅。Cola 先写每个镜头从哪句开始、要画出什么，再用 `new --story story.txt --storyboard beats.json --audio cola --out my-book` 创建工程。新工程使用厚页图册，人物和布景收伏到右页，随页绕书脊翻过。分镜可以指定同一镜头内的多张完整姿态、各自的接触时刻和连续的推拉摇移。例如点灯人踩上第二格时，镜头沿梯上移，再停在他的手、火柴与灯芯上。只有文稿时，程序也会按原文分镜。Cola 用 `art-next` 逐件生图，用 `audio-next` 完成表演轨。详见[分镜格式](references/storyboard.md)。你可以点名账号里的音色，或交给它已经录好的声音。

通用书体用包边硬封、书脊、书签和随页数变化的纸叠。人物先收，布景随后折平。双面印刷的书页绕脊弯起，背面的插画落成下一跨页的左页，下一组布景和人物依次立起。竖屏镜头跟随书脊和折页，横屏镜头交代整本书。最后一页停在结尾画面。

复现《国王》双页时，安装依赖后执行：

```sh
node scripts/paperbook.mjs example patience --kind spread --out my-spread
node scripts/paperbook.mjs render --project my-spread --width 1280 --profile web --deep --out wide.mp4
node scripts/paperbook.mjs render --project my-spread --width 720 --ratio 9:16 --profile web --deep --out portrait.mp4
```

## 独立运行

Node.js 22+。首次渲染需要 Chrome 或 Chromium，以及 PATH 中的 FFmpeg、ffprobe。工程包解压使用 tar。打开已发布的成片只需 Node 与系统播放器。非标准浏览器路径可通过 PAPERBOOK_CHROME 指定，下载缓存可用 PAPERBOOK_CACHE 指定。

```sh
git clone https://github.com/guorongtang/paperbook-studio
cd paperbook-studio
node scripts/paperbook.mjs example patience --kind zh --open
node scripts/paperbook.mjs setup
node scripts/paperbook.mjs doctor
node scripts/paperbook.mjs example patience --kind project --out my-book
node scripts/paperbook.mjs render --project my-book --lang zh --from 04:43 --to 04:45 --width 960 --out landing.mp4 --deep
node scripts/paperbook.mjs play --file landing.mp4
```

用新故事时，从一页一段的文稿建立底稿，或把完整的角色、画稿、动作事件和分轨写入工程规格。Agent 可以调用当前环境的生图工具准备整姿画稿，也可以使用你提供的素材。独立终端的 `record` 通过 ListenHub OpenAPI 使用 Seed Audio 1.5，优先读取环境变量 LISTENHUB_API_KEY，也支持 ListenHub CLI 已保存的 OpenAPI 配置（listenhub openapi config set-key）。已录好的案例可以离线重渲。中文和英文各有表演时间线。

```sh
node scripts/paperbook.mjs new --story story.txt --out new-book --lang zh
# Generate and register the artwork returned by art-next before rendering.
node scripts/paperbook.mjs art-next --project new-book
node scripts/paperbook.mjs record --project new-book --lang zh
node scripts/paperbook.mjs render --project new-book --lang zh --out story.mp4
```

程序输出 JSON，错误使用非零退出码。使用 help 查看所有命令。工程格式、换稿和口型说明见[格式参考](references/project.md)。声音制作和逐帧复核见[导演手册](references/directing.md)。技能入口见 [SKILL.md](SKILL.md)。

## Credits

Papercraft and Papertrails by Shikhar provide the paper materials and mechanisms. Three.js provides the scene runtime. The Zelda fan film features Nintendo characters. Licensing and attribution details are in [NOTICE.md](NOTICE.md).

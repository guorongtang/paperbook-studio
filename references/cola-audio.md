# Cola 的 Seed Audio 1.5 录音流程

宿主协议为 [Cola PR #7058](https://github.com/marswaveai/cola/pull/7058)，已对照版本 `d2ccfb183d` 的工具实现。外部 CLI 负责工程、音轨和任务回执，带有 `gen_audio` 的 Cola 会话负责提供音色、估价、生成和保存文件。先在 Cola 调 `tool_search` 查找 `gen_audio`，在后续工具轮使用返回的 schema。普通终端可继续使用原来的 `record` OpenAPI 路径。

## 给每一条声音选入口

| 要听见什么 | 工程写法 |
| --- | --- |
| 国王压住火气，轻声说「慢一点」 | `voice` 或 `dialogue` cue 填字幕 `text`，在 `colaAudio` 选 `create`，写表演方向与实际台词。用 `list_voices` 返回的 ID 填 `voice_ids`。角色对白另填 `actor` 并登记口型。 |
| 书页翻转、木桥碰到桥墩 | 对已完成画稿的页运行 `guide --page bridge --seconds 18 --width 640 --lock-timing --out bridge.mp4`（同时给 `--project`）。它会按已排的事件生成一段无声参考视频。按宿主规则取得素材 fileId，用 `reference_video`，传 `video` 和声音指示。锁定后，成片会核对页长、翻页及接触帧。铺满镜头的录音放在页起点。取单次接触音时选 `event`、`trimFrames` 和 `maxFrames`，再复听成片。 |
| 一条已有录音同时含对白、配乐、音效 | 用 `separate`，给出 `source_audio` 以及要分离的轨道。各 cue 填相同的生成参数，通过 `track` 选择服务返回的标签，如 `speech`、`music`、`effects`。相同语言和请求共用一次付费任务。 |
| 从已有参考视频生成另一种语言的声音 | 用 `dubbing`、`video`、`target_language`，可以提供术语表或目标字幕。纸书取音轨。各版按实际录音重新对时。 |
| 纯读稿、独立配乐或已有拟音 | 遵守会话里的工具指引。可复用工程已有音轨，或登记从允许的声音来源导入的本地文件。需要全片使用指定的 Seed 模型时，保留对应生成回执。 |

新建工程会给表演旁白写好时间码。手写对白和视频拟音时，同样先定总长、语言、场景、声线和全段底声，再按顺序写各段的起止秒数。对参考录音标明每个 @音频N 的用途。对白只读引号内的台词，中文语速约每秒 2–4 字。

例如 18 秒无声桥面镜头，可写「[0.0s:18.0s] 远处轻风，没有人声或音乐。[6.5s:6.9s] 近处左侧的纸铰链随桥板张开，短促吱响一次」。实际秒数从本页的动作帧取得。

下面是一个对白 cue。

```json
{
  "id": "patience",
  "kind": "dialogue",
  "actor": "king",
  "text": "慢一点。",
  "file": "audio/king.wav",
  "colaAudio": {
    "mode": "create",
    "text": "5 秒，普通话，书页上的王宫。国王是年长男性，中低音，声音有细小的砂砾感。[0.0s:5.0s] 只留近讲人声，无音乐或拟音。[0.3s:2.2s] 国王吸气，忍住笑。[2.2s:5.0s] 轻声说「慢一点。」只说引号中的台词。",
    "duration_hint": 5
  }
}
```

`duration_hint` 是本次请求的预计秒数，范围大于 0 且不超过 360。文本上限 1400 字符。参考视频应为 4–360 秒的 MP4 或 MOV，最大 200 MB。参考文件用 Cola 文件 ID 或可公开访问的 URL。生成单独的人声便于从实际声音驱动嘴形。归一后的词时间相对未裁切录音，单位为秒。

## 按返回的一步执行

以下各命令都从 Skill 的 `scripts/paperbook.mjs` 执行，传同一个 `--project` 和 `--lang`。CLI 的 `call` 可原样作为 Cola 的 `tool_call` 参数，估价由当前账号的原生工具完成。

1. 运行 `audio-next`。返回 `stage=estimate` 时执行它给的估价调用。将工具的 JSON 回复或原样可见文字写入临时结果文件，运行 `audio-result --job <job> --file <结果文件>`。保留服务报价的单位，向用户报出估价，依照当前宿主指引取得确认。
宿主另支持本次任务明确要求不查费用时直接创建。仅在这种情况下用 `audio-dispatch --job <job> --skip-estimate`。程序记录跳过估价，并保留任务恢复与重复提交保护。报价接口返回 404 本身不构成授权。

2. 得到本次确认后运行 `audio-dispatch --job <job>`，执行返回的 `create_audio` 调用。CLI 会先在磁盘记下准备提交的请求。收到任务号即可用 `audio-result --job <job> --task <task_id>` 保存进度。
3. 将返回结果交给 `audio-result --job <job> --file <结果文件>`。它同时接受带 `content/details` 的 ToolResult 和原样可见文本。单输出也可以保留回复内的 `Saved to: …` 和 `task_id: …` 两行。分轨需要保留结果中的轨道标签及文件顺序。CLI 只持久保存任务号、来源和文件哈希，导入的音轨会转换为 48 kHz WAV。结果临时文件可在导入后删除。
4. 重复 `audio-next` 至 `complete`。对于已有任务，它只返回 `get_audio` 或 `retry_audio_output`。等待时被打断，先在 Cola 当前会话里找已发出的任务号。如果明确确认创建调用从未执行，`audio-dispatch --unsent` 可取回那次调用。服务明确报出不可恢复的失败，修正输入可得到新请求；确须原参数重做时用 `audio-dispatch --requote` 重新估价。
若服务返回 33016 要求给出实际台词，可制作含剧本原句与同步拟音的表演，再用 `separate` 取效果声轨。核听实际分轨，特别留意翻页和铃响处的人声残留。

5. 录音完成后，用工程的词时间、执行帧和拟音起音验收最终 MP4。旁白录好后用 `guide --page <id> --lock-timing --out guide.mp4`，它会直接采用实录页长和同一组切画事件。录音前预排可用 `--seconds` 指定参考时长。替换数据请编辑项目副本。

`audio-next` 的完成状态只统计选择 Cola 的 cue。OpenAPI cue 由 `record` 处理，已有音轨可以直接导入。两种提供方分别记账。如果当前会话缺少原生工具，明确说明可用路径和凭证要求，再按用户选择继续。

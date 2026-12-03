---
name: paperbook-studio
description: Create, play, inspect, revise and export animated three-dimensional pop-up paper story films with whole-pose character art, Chinese or English narration, dialogue, Foley and music. Use for 动态立体纸书、纸艺漫剧、纸书做同款、播放纸书正片、按时间码修改这部纸书 or pop-up book filmmaking.
---

# Paperbook Studio

Run `node "<skill-directory>/scripts/paperbook.mjs" <command>`. Resolve the skill directory from this file. All CLI replies are JSON, errors exit nonzero. Keep each user's new project in their workspace. Use the returned local MP4 path for delivery.

## Match the request

- “打开中文正片” for the Zelda case: `example patience --kind zh --open`. English uses `en`, the explicitly requested 25-second excerpt uses `preview`. Playback downloads and checks the released file, and opens the OS player. No rendering setup or API key is required.
- “照这个改”: `example patience --kind project --out <new-dir>` creates an editable copy. “用同样的手法做新故事” should create new pages and original cast. Read [directing](references/directing.md) and [project format](references/project.md).
- For a working two-page reconstruction using the approved cast, use `example patience --kind spread --out <directory>`. It uses the general book stage and renders in landscape or portrait.
- For “先给方案”, deliver page beats and sound cues. For “开始做” or delegated production, build the art, record, render, review and deliver the requested edition. Default to Chinese first and 16:9 landscape. Save a different ratio on the project only when the user asks for it.
- For timed feedback use `inspect --project <dir> --lang zh --at 02:43`. Inspect the actual output frame and adjacent poses. A single drawing may appear in many shots, mouth cels and both languages. Use `revise --asset <listed-relative-path> --with <matching-canvas-image>`, then render and review the affected span. Scope follow-up fixes to the user's project.

## Making a film

1. Divide the story into pages with a visible action for each beat. Set the action, the precise contact, the spoken line and the audible cue together. Choose who speaks on screen and when the narrator yields.
2. Generate or import transparent full-pose illustrations using available image tools. Keep consistent character reference, lighting, costume, hand count and props. Draw a single piece for a grip or intertwined figures. For speaking poses derive registered mouth cels from one drawing. Save them under the project. An unrestricted new story needs its own cast, sets and sound direction.
3. In Cola, discover `gen_audio` with `tool_search`. For a new production, read [storyboards](references/storyboard.md), write the story and its visual beats, then run `new --story <paragraphs.txt> --storyboard <beats.json> --audio cola --out <dir>`. Quote the words that start each shot and describe what becomes visible in its own drawing. Plan a contact insert, a full interacting pose, or a reaction when the text calls for one. A quiet beat can hold. Plain story input also builds an editable storyboard locally. Add `--voice <id>` for a selected ListenHub voice. Use `art-next` to get each prompt and `art-import` to register the inspected local result. The staged briefs include a shared studio and a chapter illustration for the back of each turning leaf. Keep actors and held props on their mounts through the end of a page. The stage folds the visible cast and scenery automatically. Reserve hide events for story exits. Set the story's recurring cast references. Generate every registered beat illustration, keeping connected hands and props in the same drawing. Add dialogue, Foley, ambience and music cues to the edition. The [project format](references/project.md) lists the supported fields.
4. For native Seed Audio 1.5 use `audio-next` and follow [Cola audio](references/cola-audio.md) for estimates, confirmation, dispatch and recovery. `guide` makes a silent page for picture-synced Foley. If the host lacks `gen_audio`, use local recordings or the documented direct OpenAPI route with the user's configured credentials. Measure speech and align the resulting WAV, then bind words and contacts to frames. See [sound and review](references/directing.md).
5. Run `setup` once if dependencies are missing and `doctor --deep` to test the encoder. Render a small preview (`render --width 640`), inspect the actual frames and listen at action contacts. `audit` samples the stage every frame. `review` builds a contact sheet from the exported movie. Read the longHolds in the audit report and watch each flagged interval muted to check that the story remains legible. Repair discrepancies, inspect high-risk spans frame by frame, then render the requested aspect with `--ratio 16:9|9:16|4:5`, `--profile web` for sharing and `--deep`. Keep the resulting file path and subtitle sidecar. `play --file <mp4>` opens a result on request.
6. For another language, reuse the drawings and author a separate edition score, with natural translated lines, independent takes, mouth and action timing. `edition` imports the new score. Render and verify each independently.

A running project has a write lock. Wait for the current operation or work in a second copy. After an interruption, the on-disk receipts and completed picture segments support resuming. Use distinct output filenames for revisions.

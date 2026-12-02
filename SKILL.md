---
name: paperbook-studio
description: Create, play, inspect, revise and export animated three-dimensional pop-up paper story films with whole-pose character art, Chinese or English narration, dialogue, Foley and music. Use for 动态立体纸书、纸艺漫剧、纸书做同款、播放纸书正片、按时间码修改这部纸书 or pop-up book filmmaking.
---

# Paperbook Studio

Run `node "<skill-directory>/scripts/paperbook.mjs" <command>`. Resolve the skill directory from this file. All CLI replies are JSON, errors exit nonzero. Keep each user's new project in their workspace. Use the returned local MP4 path for delivery.

## Match the request

- “打开中文正片” for the Zelda case: `example patience --kind zh --open`. English uses `en`, the explicitly requested 25-second excerpt uses `preview`. Playback downloads and checks the released file, and opens the OS player. No rendering setup or API key is required.
- “照这个改”: `example patience --kind project --out <new-dir>` creates an editable copy. “用同样的手法做新故事” should create new pages and original cast. Read [directing](references/directing.md) and [project format](references/project.md). The runnable original multilingual example is `example river-post --kind project --out <new-dir>`.
- For “先给方案”, deliver page beats and sound cues. For “开始做” or delegated production, build the art, record, render, review and deliver the requested edition. Default to Chinese first.
- For timed feedback use `inspect --project <dir> --lang zh --at 02:43`. Inspect the actual output frame and adjacent poses. A single drawing may appear in many shots, mouth cels and both languages. Use `revise --asset <listed-relative-path> --with <matching-canvas-image>`, then render and review the affected span. Scope follow-up fixes to the user's project.

## Making a film

1. Divide the story into pages with a visible action for each beat. Set the action, the precise contact, the spoken line and the audible cue together. Choose who speaks on screen and when the narrator yields.
2. Generate or import transparent full-pose illustrations using available image tools. Keep consistent character reference, lighting, costume, hand count and props. Draw a single piece for a grip or intertwined figures. For speaking poses derive registered mouth cels from one drawing. Save them under the project. An unrestricted new story needs its own cast, sets and sound direction.
3. Write a version-1 `book.json` as described in [the format](references/project.md), or use `new --story <paragraphs.txt> --out <new-dir>` for a narrated first draft and add the art and cues. Place dialogue, Foley, score and ambience on separate cues. Keep narration present through the story, with short intentional pauses. Use the example JSON for an authored five-page film.
4. `doctor` checks prerequisites. For a render with missing Node modules, run `setup` once. Chrome/Chromium, FFmpeg and ffprobe must be available. Set PAPERBOOK_CHROME for a nonstandard browser path. For new Seed recordings use the existing ListenHub CLI OpenAPI configuration or configure LISTENHUB_API_KEY in the environment and run `record`. Re-running resumes issued jobs. Import approved audio when the project has it. Record in the requested language and validate the returned model. Use the host's transcription capability for word times, then bind spoken words to actions and mouth timing. Follow [sound and review](references/directing.md).
5. Render a small preview (`render --width 640`), inspect the actual frames and listen at action contacts. `audit` samples the stage every frame. `review` builds a contact sheet from the exported movie. Repair discrepancies, inspect high-risk spans frame by frame, then render the master at 1920 with `--deep`. Keep the resulting file path and subtitle sidecar. `play --file <mp4>` opens a result on request.
6. For another language, reuse the drawings and author a separate edition score, with natural translated lines, independent takes, mouth and action timing. `edition` imports the new score. Render and verify each independently.

A running project has a write lock. Wait for the current operation or work in a second copy. After an interruption, the on-disk receipts and completed picture segments support resuming. Use distinct output filenames for revisions.

# Drawing the story

For a production in Cola, write one paragraph per spread and pair it with an editorial storyboard. Pick moments the viewer must be able to understand with the sound muted. A grip or handoff gets a complete drawing of the touching pieces. A broken rung can fill a paper insert. A quiet reaction can hold its own shot. Keep the same object, costume, lighting, and direction of movement across a cut.

For the paragraph `木梯第三格断了。小王子接住梯脚。点灯人低下头看他。`, use the following file with `new --story story.txt --storyboard beats.json --audio cola --out my-book`.

```json
{
  "pages": [{
    "page": "p1",
    "environment": "黄昏的石砌庭院，远处的山脊和石板铺地。",
    "beats": [
      {"at":"木梯第三格","view":"detail","draw":"第三格从中间裂开，露出浅色木茬，两截仍连在梯框上。"},
      {"at":"小王子接住","view":"action","draw":"画完整的侧身纸偶。小王子肩头抵住梯框，双手抱住同一根梯脚。"},
      {"at":"点灯人低下头","view":"reaction","draw":"画点灯人向下看的半身纸偶，手套仍扣在梯框上。","hold":true}
    ]
  }]
}
```

Supply one page per paragraph, in order, using IDs p1, p2 and so on. Describe the empty location, surfaces and light in the optional page-level `environment`. The default skyline has a die-cut upper edge. For a fully printed rectangular sky behind the actors, set `"backdrop": "panel"` on that storyboard page. Both set pieces are folded on their own hinges. Cast sheets belong in `book.artReferences`, empty location references in `book.sceneryReferences`. Each `at` quotes the beginning of its shot from the narration. Start the first shot at the start of the paragraph. `draw` describes the actual illustration. Choose `wide`, `action`, `detail` or `reaction` for framing. Use `hold: true` for a deliberate sustained image. Each beat creates a separately mounted print, its own image-generation brief, a cut and a camera setup. Generate each brief with `art-next` and register the result with `art-import`. Use the returned reference for consistent characters. For native image services returning JPEG, the cutout prompt reserves a solid magenta backing. `art-import` detects that backing, removes it including in cutout openings, and preserves the original canvas registration. Inspect translucent edges against the scene. An opaque drawing on an unrecognized backing returns `ART_MATTE`. For on-camera dialogue, register the mouth cels on the visible shot layer (for example, beat3) and use that layer ID as the dialogue actor.

The creation receipt lists each print and any estimated long holds to review before generating images.

Plain `new --story` also stages the book. Its offline planner uses sentence and clause boundaries and recognizable changes in Chinese and English. The explicit storyboard gives the host creative control in any language.

**Timing.** An edition's `visualTiming.cue` names the original narration. Its event fractions distribute cuts across the trimmed duration of the actual performance. When the cue supplies matching word alignment, a quoted word onset can place the cut precisely. An explicit edition event or word anchor can set an exact contact. A Foley cue can name the same event. For a silent guide, estimated cuts fit the requested body duration. If you replace the narration with several performances, replace the edition's visualTiming with explicit events or word anchors for those cues before locking the guide.

**Review.** `inspect --at <seconds>` reports the active visual beat. `audit --out audit.json` lists uninterrupted runs of six seconds or longer on a single spread under `visualCoverage`, with frame ranges and files. Identical drawing bytes at different paths count as one picture. Camera moves, mouth cels and the page turn do not reset this clock. Watch the flagged intervals muted. Only the filmmaker can judge whether two different drawings tell distinct parts of the story.

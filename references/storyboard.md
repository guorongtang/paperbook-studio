# Drawing the story

For a production in Cola, write one paragraph per spread and pair it with an editorial storyboard. Pick moments the viewer must be able to understand with the sound muted. Draw the person and the held object together through a grip or handoff. Frame a broken rung in the ladder where it takes the climber’s weight. A quiet reaction can hold its own shot. Keep the same object, costume, lighting, and direction of movement across a cut.

## Camera direction

In the shot notes, name the starting frame, the visible action that motivates the move and the frame where it settles. A steady shot can carry several new whole-pose drawings. Use the landings of feet, the position of a hand on its prop or a change in gaze to motivate framing. Check that the action reads at normal speed with the sound muted.

For example, in 《寄给明天的星光》 a two-shot establishes the prince bracing the ladder and the lamplighter above him. When a boot finds the next rung, the camera can travel up with the climber; keep part of the ladder in view to show the height gained. As he strikes the last match, a push can settle on his face, hand, match and wick. Hold through ignition. When the light reaches the prince, a pullback can reveal both faces. These cues depend on what actually happens in this story.

Encode a motivated move on the beat. For example, `"move":{"kind":"track","from":{"y":-0.1},"to":{"y":0.15},"start":0.15,"end":0.8}` travels upward with the climber and settles. Kinds are push, pull, pan, track and hold. A pan turns the aim from a fixed eye. A track translates the eye and aim together. x and y are offsets in subject heights, positive right and up. Scale is camera distance relative to the shot (0.75 closer, 1.35 wider). Omitted start/end use the full shot. To time around a sound, put a shot boundary or edition event on the measured contact. Check the actual move in the exported picture.

For successive drawings within a single shot, put `"phases":[{"at":0.35,"draw":"完整双人整姿，靴子踩实上一格，下面的人托住梯脚"},{"at":0.7,"draw":"完整双人整姿，点灯人移过重心，肩头升高，梯脚仍在原位"}]` alongside the first `draw`. Fractions run between this beat and the next one, using the recorded duration. The art queue makes each registered drawing against the same base. In a hand-edited project, use layer poses with a named event or an exact frame when recording and picture need a common contact. With a tight close-up, keep the person, prop and its supporting structure in the source artwork.

New staged books use the atlas binding by default. For an existing book set `"binding":"atlas"` at the root. The left page is the chapter print. The right page carries the inked floor and the freestanding scenery and cast. For distinct near and middle distance pieces put a page-level array such as `"scenery":[{"draw":"深蓝纸山脊，完整山形，底部留折线","x":-2.8,"z":-1.5,"height":1.4}]` in the storyboard. Each entry creates an art brief and a hinged layer. Omit the field for one middle-distance landmark drawn for the location, or use an empty list for a deliberately bare stage. In an existing project use page layers with `"role":"scenery"`, at different z positions, with their own complete cutout. Use the reference film’s fold, sweep and rise for transitions.

For the paragraph `木梯第三格断了。小王子接住梯脚。点灯人低下头看他。`, use the following file with `new --story story.txt --storyboard beats.json --audio cola --out my-book`.

```json
{
  "pages": [{
    "page": "p1",
    "environment": "黄昏的石砌庭院，远处的山脊和石板铺地。",
    "beats": [
      {"at":"木梯第三格","view":"action","draw":"画点灯人踩空瞬间的完整侧身姿态与承重的木梯。手紧扣梯框，鞋底压住裂开的第三格，断口露出浅色木茬。"},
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

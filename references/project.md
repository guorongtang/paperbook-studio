# Project format v1

A project directory contains book.json and its own relative art and audio files. Times are integer frames at **30 fps**. The exclusive end of a requested render is the first frame omitted. Use `inspect` for the actual runtime of a recorded edition. For a new data-driven project, `new --story story.txt --out my-book` creates an editable book.json.

| Field | Meaning |
| --- | --- |
| version, kind, fps, title | Set version to 1, kind to book and fps to 30. |
| pages | Ordered array of pages with unique stable id, title (string or language dictionary), palette (lagoon/orchard/dusk/ivory), camera (wide/close), layers, events and actions. |
| layer | id, file (transparent artwork), height, x and z in book units. Half-width is 5.45, half-depth 3.10. x selects the mounting leaf. Optional toX slides a whole card, tilt is radians, drop is travel above the contact plane. |
| poses, mouths | A layer's optional poses array changes the entire drawing by frame or named event. mouths is an array of complete matching-canvas cels in closed, partly open and open order. |
| events, actions | events maps names to local frames. Each action names layer, event and motion dip. The dip reaches its contact at the prescribed frame. |
| editions | Dictionary keyed by language. Each list is in page order. Each entry names page, minFrames, cues, optional event overrides and turnFrames. Actual speech or Foley can lengthen the page. The fold and turn follow its body. |
| cue | Unique id, kind (voice/dialogue/foley/ambience/music), relative file, optional linear gain, frame or event. A dialogue cue supplies actor. A spoken cue supplies text for subtitles. Music and ambience loop across the page and fade. Set relative to turn for page Foley. |
| recording | Optional seed object with text (performance directions), voices (speaker objects), durationHint in seconds. For imported files omit seed. record saves a WAV and a verified receipt outside the public deliverables. |
| timing | Optional alignment file is JSON containing words with word/start/end in seconds measured from the raw take. Edition anchors map an event to {cue,index,edge,offset}; index is zero-based, edge is start or end and offset is in frames. Set a default numeric event on the page and use edition overrides for the performed timing. |
| lipFrames | Exact authored mouth indices per audible speech frame override the default measured speech opening and closure. inspect reports cue lengths. Without word alignment or explicit mouth exposures, the fallback is audio-level animation. |
| colaAudio | Native Seed request on an edition cue. Supply mode, duration_hint and the mode-specific fields. A single cue selects either colaAudio or seed. Output is a project-relative WAV. Details in [Cola audio](cola-audio.md). |
| sync, maxFrames | `sync: "picture"` preserves leading silence relative to the clip start. Video-guided audio, dubs and stems default to picture sync when there is no contact event. Set a named event for a trimmed contact sound, `trimFrames` for an exact source in-point, and `maxFrames` to isolate a single accent. |
| ratio, set | Optional book ratio is 16:9, 9:16 or 4:5. Render can override it. A page's set may name project-relative floor, backdrop and studio images. Each painted floor and skyline is split across hinged leaves. Optional arches specify width, height, z and color. |
| layers and shots | Optional layer show/hide name page events. lift raises the printed pose while the book is open. Shots name an event, subject layer, vertical span and subjectWidth in book units. Optional focusY is a fraction of pose height. During turns the camera eases back to the full binding. |
| artBriefs | Staged onboarding creates one list per page. Each brief has a file, role, image ratio, art direction and optional reference to an earlier registered drawing. Edit the brief and recurring book.artReferences (cloud file IDs or public URLs) before generating. |

Timecodes such as 02:43 resolve to frame 4890. A figure file can appear on several pages or in several language editions. revise saves the prior drawing under .paperbook/revisions and replaces the registered file after checking its format and canvas dimensions. Renders go to a fresh output name; repeated work reuses cached pictures. To roll back a picture, pass its saved file to revise.

The editable Patience project has kind patience. Its authored Three.js scenes, original camera choreography, cutouts, frame traces, editable score files, original recordings, mixed tracks and subtitle tracks are in the release archive. inspect reads its shipped frame traces. After changing the case choreography itself, regenerate the traces before relying on them for locating assets. Render reads its stage code, artwork, score and selected final sound track. Generic books use the data-driven format above.

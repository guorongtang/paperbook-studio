import { validMove } from '../stage/shot.js';
import path from 'node:path';
import { alignedBeatFrames } from './storyboard.mjs';
import { audioNext, readyNativeFiles } from './cola-audio.mjs';
import { inside, readJSON, exists, run, saveJSON, fileHash } from './io.mjs';

export const FPS = 30,
  rate = 48000,
  samples = rate / FPS;
export const sampleAt = (frame, fps = FPS, sampleRate = rate) =>
  Math.round((frame * sampleRate) / fps);
const speech = new Set(['voice', 'dialogue']);
function frames(n, label) {
  if (!Number.isSafeInteger(n) || n < 0)
    throw Error('Invalid frame for ' + label);
  return n;
}
function unique(items, label) {
  const ids = items.map((v) => v.id);
  if (
    ids.some((id) => typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id)) ||
    new Set(ids).size !== ids.length
  )
    throw Error('Expected unique IDs for ' + label);
}
async function waveform(dir, file) {
  const hash = await fileHash(file),
    cached = path.join(dir, '.paperbook', 'analysis', hash + '.json');
  if (await exists(cached)) return readJSON(cached);
  const pcm = await run('ffmpeg', [
    '-v',
    'error',
    '-i',
    file,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '48000',
    '-f',
    's16le',
    '-'
  ]);
  const values = [];
  for (let i = 0; i < pcm.length; i += samples * 2) {
    let energy = 0,
      count = 0;
    for (let j = i; j + 1 < Math.min(i + samples * 2, pcm.length); j += 8) {
      energy += (pcm.readInt16LE(j) / 32768) ** 2;
      count++;
    }
    values.push(Math.sqrt(energy / Math.max(1, count)));
  }
  const cutoff = Math.max(0.001, Math.max(...values.slice(0, 30000)) * 0.035);
  let first = values.findIndex((v) => v > cutoff),
    last = values.findLastIndex((v) => v > cutoff);
  if (first < 0) throw Error('Silent recording: ' + file);
  const sorted = values.filter((v) => v > cutoff).sort((a, b) => a - b),
    mid = sorted[Math.floor(sorted.length * 0.57)];
  const result = {
    first,
    last,
    total: values.length,
    mouth: values.map((v) => (v < cutoff ? 0 : v < mid ? 1 : 2))
  };
  await saveJSON(cached, result);
  return result;
}
export function layerFiles(layer) {
  return [
    ...new Set(
      [
        layer.file,
        ...(layer.mouths || []),
        ...(layer.poses || []).map((p) => p.file)
      ].filter(Boolean)
    )
  ];
}
export function pageFiles(page) {
  return [
    ...new Set(
      [
        page.set?.floor,
        page.set?.verso,
        page.set?.studio,
        page.set?.backdrop,
        ...(page.layers ?? []).flatMap(layerFiles)
      ].filter(Boolean)
    )
  ];
}
export async function compile(dir, lang, guide) {
  const b = await readJSON(path.join(dir, 'book.json'));
  if (b.version !== 1 || b.fps !== 30)
    throw Error('Expected book format v1 at 30 fps');
  if (b.kind === 'patience') {
    if (guide) throw Error('Picture guides use an editable book page');
    if (!b.languages.includes(lang)) throw Error('Unknown language: ' + lang);
    return {
      kind: b.kind,
      lang,
      frames: b.frames,
      trace: await readJSON(path.join(dir, 'trace', lang + '.json'))
    };
  }
  if (b.kind !== 'book' || !Array.isArray(b.pages) || !b.pages.length)
    throw Error('Book must have pages');
  if (
    !guide &&
    b.editions?.[lang]?.some((p) => p.cues?.some((c) => c.colaAudio))
  )
    await audioNext(dir, b, lang, true);
  if (b.binding !== undefined && !['atlas', 'spread'].includes(b.binding))
    throw Error('Choose atlas or spread binding');
  unique(b.pages, 'pages');
  const edition = b.editions?.[lang];
  if (!Array.isArray(edition) || edition.length !== b.pages.length)
    throw Error('Incomplete edition: ' + lang);
  if (
    guide &&
    (!b.pages.some((p) => p.id === guide.page) ||
      (guide.frames !== undefined &&
        (!Number.isInteger(guide.frames) ||
          guide.frames < 120 ||
          guide.frames > 10800)))
  )
    throw Error('Choose a page and a 4–360 second guide');
  const ready = guide ? await readyNativeFiles(dir, b, lang) : null;
  let start = 0;
  const pages = [];
  for (const [i, src] of b.pages.entries()) {
    if (guide && guide.page !== src.id) continue;
    const score = edition[i];
    if (score.page !== src.id)
      throw Error('Edition page order differs at ' + src.id);
    const layers = src.layers || [];
    unique(layers, 'layers');
    for (const l of layers) {
      if (!Number.isFinite(l.height) || l.height <= 0)
        throw Error('Invalid layer height: ' + l.id);
      if (
        l.baseline !== undefined &&
        (!Number.isFinite(l.baseline) || l.baseline < 0 || l.baseline > 1)
      )
        throw Error('Invalid support baseline: ' + l.id);
      for (const f of layerFiles(l))
        if (!(await exists(inside(dir, f)))) throw Error('Missing art: ' + f);
      if (!l.file) throw Error('Missing layer file: ' + l.id);
    }
    for (const file of [
      src.set?.floor,
      src.set?.verso,
      src.set?.studio,
      src.set?.backdrop
    ].filter(Boolean))
      if (!(await exists(inside(dir, file))))
        throw Error('Missing scenery: ' + file);
    const events = { ...src.events, ...score.events };
    for (const [k, v] of Object.entries(events)) frames(v, k);
    for (const arch of src.set?.arches ?? []) {
      if (
        ![arch.width, arch.height, arch.z].every(Number.isFinite) ||
        arch.width <= 0.5 ||
        arch.width > 10.7 ||
        arch.height <= 0.3 ||
        Math.abs(arch.z) > 3 ||
        (arch.event && !Object.hasOwn(events, arch.event))
      )
        throw Error('Invalid arch on ' + src.id);
    }
    for (const layer of layers)
      for (const key of [
        layer.show,
        layer.hide,
        ...(layer.poses ?? []).map((p) => p.event)
      ].filter(Boolean))
        if (!Object.hasOwn(events, key))
          throw Error('Unknown layer event: ' + key);
    for (const shot of src.shots ?? []) {
      if (
        !Object.hasOwn(events, shot.event) ||
        !layers.some((l) => l.id === shot.subject) ||
        (shot.move !== undefined && !validMove(shot.move)) ||
        !(shot.span > 0) ||
        !(shot.subjectWidth > 0)
      )
        throw Error('Invalid camera shot on ' + src.id);
    }
    for (const action of src.actions || [])
      if (
        !layers.some((l) => l.id === action.layer) ||
        !Object.hasOwn(events, action.event)
      )
        throw Error('Unbound action on ' + src.id);
    const anchored = score.anchors || {};
    const cues = [];
    unique(score.cues || [], 'cues');
    const timing = score.visualTiming;
    const placeDrawings = (at, length) => {
      for (const [event, fraction] of Object.entries(timing.fractions)) {
        if (
          !Object.hasOwn(events, event) ||
          !Number.isFinite(fraction) ||
          fraction < 0 ||
          fraction >= 1
        )
          throw Error('Invalid visual timing for ' + event);
        if (!Object.hasOwn(score.events ?? {}, event))
          events[event] = at + Math.floor(length * fraction);
      }
    };
    if (timing) {
      const voice = score.cues?.find(
        (c) => c.id === timing.cue && speech.has(c.kind)
      );
      if (!voice || !timing.fractions || typeof timing.fractions !== 'object')
        throw Error(
          'Visual timing needs a narration cue and event fractions on ' + src.id
        );
      if (guide?.frames !== undefined) {
        const turn =
          score.turnFrames ??
          score.pictureGuide?.turn ??
          (i + 1 < b.pages.length
            ? 54
            : score.cues.some((c) => c.relative === 'turn')
              ? 30
              : 0);
        const at = voice.frame ?? 0;
        placeDrawings(at, Math.max(1, guide.frames - turn - at - 5));
      }
    }
    let voiceEnd = 0,
      body = Math.max(40, frames(score.minFrames ?? 60, src.id));
    for (const cue of [...(score.cues || [])].sort(
      (a, b) => Number(!speech.has(a.kind)) - Number(!speech.has(b.kind))
    )) {
      if (
        !['voice', 'dialogue', 'foley', 'music', 'ambience'].includes(cue.kind)
      )
        throw Error('Unknown track kind ' + cue.kind);
      const file = inside(dir, cue.file);
      if (
        guide &&
        (cue.colaAudio ? !ready.has(cue.file) : !(await exists(file)))
      ) {
        if (guide.frames === undefined && speech.has(cue.kind))
          throw Object.assign(
            Error(
              'Record the narration or specify the silent guide duration using --seconds'
            ),
            { code: 'GUIDE_DURATION', location: src.id }
          );
        continue;
      }
      if (!(await exists(file)))
        throw Error(
          'Missing audio ' + cue.file + ' (record or import the edition first)'
        );
      const info = await waveform(dir, file);
      let at =
        cue.event !== undefined
          ? events[cue.event]
          : (cue.frame ?? (speech.has(cue.kind) ? voiceEnd + 5 : 0));
      let contactTrim;
      if (cue.syncPoint !== undefined) {
        const point = cue.syncPoint;
        if (
          cue.kind !== 'foley' ||
          !point ||
          !Object.hasOwn(events, point.event) ||
          !Number.isSafeInteger(point.sourceFrame) ||
          point.sourceFrame < 0 ||
          point.sourceFrame > info.last ||
          cue.event !== undefined ||
          cue.frame !== undefined ||
          cue.relative !== undefined ||
          cue.trimFrames !== undefined
        )
          throw Object.assign(
            Error(
              'A Foley syncPoint needs a page event and an audible source frame; it sets the take placement and trim.'
            ),
            {
              code: 'FOLEY_SYNC_POINT',
              location: { page: src.id, cue: cue.id }
            }
          );
        const offset = events[point.event] - point.sourceFrame;
        at = Math.max(0, offset);
        contactTrim = Math.max(0, -offset);
      }
      frames(at, cue.id);
      if (
        cue.kind === 'dialogue' &&
        !layers.some((l) => l.id === cue.actor && l.mouths?.length >= 2)
      )
        throw Error(
          'Dialogue needs a matching actor with mouth cels: ' + cue.id
        );
      const pictureSync =
        contactTrim !== undefined ||
        cue.sync === 'picture' ||
        (cue.sync === undefined &&
          !cue.event &&
          ['reference_video', 'dubbing', 'separate'].includes(
            cue.colaAudio?.mode
          ));
      const trim = frames(
        contactTrim ??
          cue.trimFrames ??
          (!pictureSync && (speech.has(cue.kind) || cue.kind === 'foley')
            ? info.first
            : 0),
        cue.id
      );
      if (trim > info.last) throw Error('Audio trim beyond take ' + cue.id);
      if (
        cue.maxFrames !== undefined &&
        !(Number.isSafeInteger(cue.maxFrames) && cue.maxFrames > 0)
      )
        throw Error('Invalid take length for ' + cue.id);
      const length = Math.min(info.last - trim + 1, cue.maxFrames ?? Infinity),
        gain = cue.gain ?? 1;
      if (!Number.isFinite(gain) || gain < 0 || gain > 8)
        throw Error('Invalid cue gain ' + cue.id);
      if (cue.syncPoint && cue.syncPoint.sourceFrame >= trim + length)
        throw Object.assign(
          Error('The Foley excerpt ends before its sync point'),
          { code: 'FOLEY_SYNC_POINT', location: { page: src.id, cue: cue.id } }
        );
      const out = { ...cue, at, trim, length, gain };
      out.pictureSync = pictureSync;
      delete out.seed;
      delete out.colaAudio;
      if (speech.has(cue.kind)) {
        if (at < voiceEnd) throw Error('Overlapping voices: ' + cue.id);
        voiceEnd = at + length;
        out.mouth = info.mouth.slice(trim, trim + length);
        if (timing?.cue === cue.id) placeDrawings(at, length);
        if (cue.alignment) {
          const aligned = await readJSON(inside(dir, cue.alignment)),
            words =
              aligned.words ??
              (Array.isArray(aligned.segments)
                ? aligned.segments.flatMap((segment) => segment?.words ?? [])
                : undefined);
          if (
            !Array.isArray(words) ||
            !words.length ||
            words.some(
              (w) =>
                !Number.isFinite(w.start) ||
                w.end < w.start ||
                !Number.isFinite(w.end)
            )
          )
            throw Error('Invalid word alignment: ' + cue.id);
          if (timing?.cue === cue.id) {
            const measured = alignedBeatFrames(
              src.visualBeats ?? [],
              out,
              words
            );
            const candidate = { ...events };
            for (const [event, frame] of Object.entries(measured))
              if (
                Object.hasOwn(timing.fractions, event) &&
                !Object.hasOwn(score.events ?? {}, event)
              )
                candidate[event] = frame;
            const cuts = (src.visualBeats ?? []).map(
              (beat) => candidate[beat.event]
            );
            // A partial transcript can put a measured onset across an estimated
            // neighbour. Keep the original ordered edit until that cue is resolved.
            if (cuts.every((frame, index) => !index || frame > cuts[index - 1]))
              Object.assign(events, candidate);
          }
          for (const [event, anchor] of Object.entries(anchored)) {
            if (anchor.cue !== cue.id) continue;
            const word = words[anchor.index];
            if (!word) throw Error('Word anchor outside ' + cue.id);
            events[event] = frames(
              Math.max(
                0,
                at -
                  trim +
                  Math.round(
                    30 * (anchor.edge === 'end' ? word.end : word.start)
                  ) +
                  (anchor.offset || 0)
              ),
              event
            );
          }
          if (cue.kind === 'dialogue') {
            for (let i = 0; i < length; i++) {
              const sec = (i + trim + 0.5) / 30,
                w = words.find(
                  (w) => sec >= w.start - 0.025 && sec <= w.end + 0.025
                );
              if (!w || (/^[bmp]/i.test(w.word.trim()) && sec - w.start < 0.06))
                out.mouth[i] = 0;
            }
          }
        }
        if (cue.lipFrames) {
          if (
            !cue.lipFrames.every((x) => Number.isInteger(x) && x >= 0) ||
            cue.lipFrames.length !== length
          )
            throw Error('Invalid lipFrames: ' + cue.id);
          out.mouth = cue.lipFrames;
        }
      }
      if (
        !pictureSync &&
        cue.relative !== 'turn' &&
        cue.kind !== 'music' &&
        cue.kind !== 'ambience'
      )
        body = Math.max(body, at + length + 5);
      cues.push(out);
    }
    let lastDrawing = -1;
    for (const beat of src.visualBeats ?? []) {
      const frame = events[beat.event];
      if (!Number.isInteger(frame) || frame <= lastDrawing)
        throw Object.assign(
          Error('Visual beats must be visible in story order: ' + beat.event),
          {
            code: 'VISUAL_TIMING',
            location: { page: src.id, event: beat.event }
          }
        );
      lastDrawing = frame;
    }
    for (const v of Object.values(events)) body = Math.max(body, v + 6);
    const hasNext = i + 1 < b.pages.length;
    const turn = frames(
      score.turnFrames ??
        score.pictureGuide?.turn ??
        (hasNext ? 54 : cues.some((cue) => cue.relative === 'turn') ? 30 : 0),
      'turn'
    );
    for (const c of cues)
      if (c.pictureSync && c.relative !== 'turn')
        body = Math.max(body, c.at + c.length - turn);
    const fixedFrames = guide?.frames ?? score.pictureGuide?.frames;
    if (fixedFrames !== undefined) {
      const fixedBody = frames(fixedFrames, src.id) - turn;
      if (body > fixedBody)
        throw Object.assign(
          Error(
            'Extend the picture guide to cover the performance on ' + src.id
          ),
          { code: 'PICTURE_TIMING_CHANGED', location: { page: src.id } }
        );
      body = fixedBody;
      if (body < 16 || Object.values(events).some((f) => f >= body))
        throw Error('Guide duration must include all page events and the turn');
    }
    if (
      !guide &&
      score.pictureGuide &&
      (score.pictureGuide.turn !== turn ||
        Object.entries(score.pictureGuide.events).some(
          ([id, frame]) => events[id] !== frame
        ))
    )
      throw Object.assign(
        Error('Regenerate the picture guide after changing action timing'),
        { code: 'PICTURE_TIMING_CHANGED', location: { page: src.id } }
      );
    if (hasNext && turn < 12)
      throw Error('Allow at least 12 frames for a physical page turn');
    for (const cue of cues)
      if (cue.relative === 'turn') cue.at = body + Math.floor(turn * 0.47);
    if (guide && (body + turn < 120 || body + turn > 10800))
      throw Object.assign(
        Error(
          'The measured page must fit a 4–360 second guide. Set --seconds to pad a short page or divide a long page.'
        ),
        { code: 'GUIDE_DURATION', location: src.id }
      );
    for (const layer of layers) {
      const begin = events[layer.show] ?? 0;
      const stop = events[layer.hide] ?? body;
      let prior = begin;
      for (const pose of layer.poses ?? []) {
        if (pose.within === undefined) continue;
        const f = begin + Math.floor((stop - begin) * pose.within);
        if (
          !Number.isFinite(pose.within) ||
          pose.within <= 0 ||
          pose.within >= 1 ||
          f <= prior ||
          f >= stop
        )
          throw Object.assign(
            Error('Pose phase needs a distinct frame inside its active shot'),
            { code: 'POSE_TIMING', location: layer.id }
          );
        pose.frame = f;
        prior = f;
      }
    }
    const nextSource = b.pages[i + 1];
    let arrival;
    if (b.binding === 'atlas' && nextSource) {
      const nextEvents = { ...nextSource.events, ...edition[i + 1].events };
      const layers = (nextSource.layers ?? [])
        .filter(
          (layer) =>
            (!layer.show || nextEvents[layer.show] === 0) &&
            (!layer.hide || nextEvents[layer.hide] > 0)
        )
        .map((layer) => {
          const pose = layer.poses?.findLast(
            (p) => (p.event ? nextEvents[p.event] : p.frame) === 0
          );
          return {
            ...layer,
            file: pose?.file ?? layer.file,
            poses: [],
            mouths: []
          };
        });
      arrival = {
        ...nextSource,
        layers,
        events: nextEvents,
        cues: [],
        spreadIndex: i + 1,
        spreadCount: b.pages.length,
        body: 60,
        turn: 0,
        title:
          typeof nextSource.title === 'string'
            ? nextSource.title
            : (nextSource.title?.[lang] ?? nextSource.id),
        nextPrint: null
      };
    }
    const page = {
      ...src,
      spreadIndex: i,
      spreadCount: b.pages.length,
      nextPrint: b.pages[i + 1]
        ? {
            ...(arrival ? { arrival } : {}),
            floor: b.pages[i + 1].set?.floor,
            verso: b.pages[i + 1].set?.verso,
            palette: b.pages[i + 1].palette ?? 'lagoon'
          }
        : null,
      layers,
      events,
      title:
        typeof src.title === 'string'
          ? src.title
          : (src.title?.[lang] ?? src.id),
      cues,
      start,
      body,
      turn,
      frames: body + turn
    };
    pages.push(page);
    start += page.frames;
  }
  return {
    kind: 'book',
    binding: b.binding,
    title: b.title,
    ratio: b.ratio ?? '16:9',
    lang,
    frames: start,
    pages
  };
}
export function locate(timeline, frame) {
  if (!Number.isInteger(frame) || frame < 0 || frame >= timeline.frames)
    throw Error('Time outside edition');
  if (timeline.kind === 'patience') {
    const st = timeline.trace[frame],
      family = (n) => n.replace(/\d+$/, '');
    const names = new Set(st.actors.map((a) => family(a.name)));
    const spans = [];
    for (let f = 0; f < timeline.trace.length; f++) {
      if (!timeline.trace[f].actors.some((a) => names.has(family(a.name))))
        continue;
      if (spans.at(-1)?.end === f) spans.at(-1).end++;
      else spans.push({ start: f, end: f + 1 });
    }
    return {
      frame,
      shot: st.shot,
      page: st.chapter,
      actors: st.actors.map((a) => 'patience/art/' + a.name + '.webp'),
      mouth: st.lip,
      relatedFrames: spans
    };
  }
  const p = timeline.pages.find((p) => frame < p.start + p.frames),
    local = frame - p.start;
  return {
    frame,
    page: p.id,
    local,
    turning: Boolean(p.nextPrint) && local >= p.body,
    ...(p.visualBeats
      ? {
          visualBeat: p.visualBeats
            .filter((beat) => local >= p.events[beat.event])
            .at(-1)
        }
      : {}),
    art: p.layers.map((l) => ({ id: l.id, files: layerFiles(l) })),
    active: p.cues
      .filter((c) => local >= c.at && local < c.at + c.length)
      .map((c) => c.id),
    events: p.events
  };
}

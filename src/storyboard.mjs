import { validMove } from '../stage/shot.js';
// A beat starts on a quoted piece of narration. The host can supply a directed
// storyboard; the local fallback keeps ordinary story files usable offline.
const contact =
  /断[了裂开]|裂开|熄灭|灭了|亮了|只剩|露出|落地|合拢|碎了|扣上|折断|点亮|划亮|\b(snaps?|snapped|breaks?|broke|splits?|shatters?|clicks?|strikes?|ignites?|lands?|landed)\b/iu;
const reaction =
  /抬眼|回头|愣住|看见|望着|松了口气|微笑|颤抖|抖了|屏住|低下头|\b(notices?|noticed|smiles?|smiled|watches|watched|gasps?|gasped|stares?|stared|realizes?|realized)\b/iu;
const action =
  /奔跑|跑去|跑向|起跑|往上|爬到|解下|扶着|扶住|抱住|顶住|撑住|握紧|抓住|跃过|接住|递给|递过|伸手|打开|推开|举起|转身|爬上|跳下|掀开|拾起|递下|托住|攀上|上去|\b(runs?|running|walks?|opens?|opened|catches|caught|hands|handed|lifts?|lifted|pushes|pushed|climbs?|climbed|reaches|reached)\b/iu;
const directions = {
  wide: 'Establish the place and the relative positions of the story subjects in a single readable tableau.',
  action:
    'Draw the telling instant of this action as one complete silhouette. Show contact, footing, hands and held objects together.',
  detail:
    'Draw the complete interacting subjects and their prop at the instant the detail changes. Keep the whole silhouette, hands and support visible in the source art; the camera frames the detail.',
  reaction:
    'Draw a dedicated reaction portrait or whole pose. Make gaze, posture and the subject of attention readable.'
};
export const views = {
  wide: { span: 3.85, subjectWidth: 4.5 },
  action: { span: 2.85, subjectWidth: 3.15 },
  detail: { span: 2.4, subjectWidth: 2.5 },
  reaction: { span: 2.5, subjectWidth: 2.7 }
};
function weight(text) {
  const words = text.replace(
    /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/gu,
    ' $1 '
  );
  return words.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
}
function framing(line) {
  // A wish or instruction describes an intention. Showing its completed
  // state here would spoil the subsequent contact.
  if (
    /要赶在|打算|想要|希望|准备要|\b(?:hopes? to|plans? to|wants? to|before .* can)\b/iu.test(
      line
    )
  )
    return 'wide';
  if (reaction.test(line)) return 'reaction';
  if (contact.test(line)) return 'detail';
  if (action.test(line)) return 'action';
  return 'wide';
}
// Keep the offline path useful when a host supplies only a story. Apply a
// pose sequence only when a verb implies observable changes of support or grip.
function actionSequence(line) {
  if (/攀|爬|往上|climb/iu.test(line))
    return {
      start: 'Show the lower planted foot just before the climb.',
      contact:
        'A foot finds the next foothold while the weight is still on the lower foot.',
      result:
        'Plant the leading foot one foothold higher and raise the hips and head toward it. Keep the support and the other characters registered so the gain in height is visible.',
      move: { kind: 'track', to: { y: 0.15 } }
    };
  if (/跑|跨过|跃过|\b(run|runs|running|leaps?)\b/iu.test(line))
    return {
      start: 'The figure plants the trailing foot to push off.',
      contact:
        'Show the full body extended into its stride with its carried objects.',
      result:
        'The leading foot takes the weight and the body follows through in the established direction.'
    };
  if (
    /接住|递给|递过|交给|托住|抓住|\b(catch|catches|hands|passes)\b/iu.test(
      line
    )
  )
    return {
      start: 'Show the complete cast poised before the transfer or catch.',
      contact:
        'Draw the complete figures at first contact, preserving the object and the old support.',
      result:
        'Transfer the weight into the receiving grip. Keep all holders and the object on the drawing.',
      move: { kind: 'push', to: { scale: 0.86 } }
    };
}
function automatic(story, lang) {
  const lines = [];
  // Sentence segmentation keeps decimals and abbreviations together. Split
  // visible changes within a sentence while retaining short dependent phrases.
  for (const { segment } of new Intl.Segmenter(lang, {
    granularity: 'sentence'
  }).segment(story)) {
    const starts = [0];
    for (const m of segment.matchAll(
      /(?<=[，,；;：:])(?!\d)|随后|紧接着|接着|然后|\b(?:and then|then|and suddenly)\b/giu
    )) {
      if (m.index > 0 && m.index < segment.length) starts.push(m.index);
    }
    const clauses = starts.map((start, i) =>
      segment.slice(start, starts[i + 1])
    );
    const moments = [];
    let pending = '';
    for (const clause of clauses) {
      pending += clause;
      const line = pending.trim();
      const leadIn =
        /(?:的时候|之时|之际|以后|之前|因为|为了)[，,]$/u.test(line) ||
        /^(?:when|while|before|because|although|if)\b.*,$/iu.test(line);
      if (
        !weight(line) ||
        leadIn ||
        (weight(line) <= 3 &&
          /[，,：:]$/u.test(line) &&
          framing(line) === 'wide')
      )
        continue;
      const last = moments.at(-1);
      // Adjacent pieces of the same description make one tableau. Keep the
      // untouched substring so the host can bind the drawing to spoken words.
      if (last && framing(line) === 'wide' && framing(last) === 'wide')
        moments[moments.length - 1] += pending;
      else moments.push(pending);
      pending = '';
    }
    if (pending && moments.length) moments[moments.length - 1] += pending;
    else if (weight(pending)) moments.push(pending);
    lines.push(...moments.map((m) => m.trim()));
  }
  if (!lines.length) lines.push(story);
  return lines.map((at) => {
    const view = framing(at);
    const beat = { at, view, draw: directions[view] };
    const sequence = view === 'action' && actionSequence(at);
    if (sequence) {
      beat.draw += ' ' + sequence.start;
      beat.phases = [
        { at: 0.4, draw: sequence.contact },
        { at: 0.72, draw: sequence.result }
      ];
      if (sequence.move) beat.move = sequence.move;
    }
    return beat;
  });
}
function invalid(page, message) {
  throw Object.assign(Error(message), {
    code: 'STORYBOARD_SPEC',
    location: page
  });
}
export function readBoard(input, pages) {
  if (!Array.isArray(input?.pages) || input.pages.length !== pages.length)
    invalid('pages', 'Supply one storyboard entry per story paragraph');
  return input.pages.map((p, i) => {
    if (p?.page !== pages[i].page || !Array.isArray(p.beats) || !p.beats.length)
      invalid(
        pages[i].page,
        'Expected page ID in story order and at least one visual beat'
      );
    if (
      p.environment !== undefined &&
      (typeof p.environment !== 'string' || !p.environment.trim())
    )
      invalid(
        p.page,
        'Describe the scenery in environment using a short string'
      );
    if (p.backdrop !== undefined && !['skyline', 'panel'].includes(p.backdrop))
      invalid(p.page, 'Choose skyline or panel for backdrop');
    if (
      p.scenery !== undefined &&
      (!Array.isArray(p.scenery) ||
        p.scenery.some(
          (piece) =>
            !piece ||
            typeof piece.draw !== 'string' ||
            !piece.draw.trim() ||
            ![piece.x, piece.z, piece.height].every(Number.isFinite) ||
            Math.abs(piece.x) > 5 ||
            Math.abs(piece.z) > 3 ||
            piece.height <= 0 ||
            piece.height > 4
        ))
    )
      invalid(
        p.page,
        'Each hinged scenery print needs a drawing, page position x/z and positive height up to 4'
      );
    return p;
  });
}
export function planBeats(page, story, lang, supplied) {
  const beats = supplied ?? automatic(story, lang);
  const total = Math.max(1, weight(story));
  let from = 0;
  const plan = beats.map((beat, i) => {
    if (
      !beat ||
      typeof beat.at !== 'string' ||
      !beat.at.trim() ||
      !Object.hasOwn(views, beat.view) ||
      typeof beat.draw !== 'string' ||
      !beat.draw.trim() ||
      (beat.hold !== undefined && typeof beat.hold !== 'boolean')
    )
      invalid(
        page,
        'Each beat needs a source quote (at), a drawing (draw) and a supported view'
      );
    if (beat.move !== undefined && !validMove(beat.move))
      invalid(page, 'Invalid camera move for ' + beat.at);
    if (
      beat.phases !== undefined &&
      (!Array.isArray(beat.phases) ||
        beat.phases.some(
          (phase, n, list) =>
            !phase ||
            !Number.isFinite(phase.at) ||
            phase.at <= (n ? list[n - 1].at : 0) ||
            phase.at >= 1 ||
            typeof phase.draw !== 'string' ||
            !phase.draw.trim()
        ))
    )
      invalid(
        page,
        'Pose phases need increasing fractions inside the beat and complete drawing directions'
      );
    const at = beat.at.trim(),
      index = story.indexOf(at, from);
    if (index < 0 || (i === 0 && weight(story.slice(0, index)) > 0))
      invalid(
        page,
        'Quotes must occur in order, starting at the beginning of the paragraph: ' +
          at
      );
    from = index + at.length;
    return {
      at,
      view: beat.view,
      draw: beat.draw.trim(),
      ...(beat.move ? { move: beat.move } : {}),
      ...(beat.phases?.length ? { phases: beat.phases } : {}),
      ...(beat.hold ? { hold: true } : {}),
      fraction: weight(story.slice(0, index)) / total
    };
  });
  // A single explicit change can be shown in two states even if the author
  // wrote it in one short sentence. A quiet tableau can hold for its line.
  if (
    !supplied &&
    plan.length === 1 &&
    ['detail', 'action'].includes(framing(story))
  ) {
    plan.unshift({
      at: story,
      view: 'wide',
      fraction: 0,
      draw: 'Show the same situation immediately before the change described in the line, with the relevant object still in its initial state.'
    });
    plan[1].fraction = 0.55;
  }
  return plan;
}

// A repeated short phrase in a different take is a poor timing anchor. Use
// paired characters for a cheap whole-paragraph check before a partial match.
function similarTranscript(source, recorded) {
  if (
    Math.min(source.length, recorded.length) <
    Math.max(6, 0.76 * Math.max(source.length, recorded.length))
  )
    return false;
  const pairs = new Map();
  for (let i = 1; i < source.length; i++) {
    const key = source.slice(i - 1, i + 1);
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  }
  let common = 0;
  for (let i = 1; i < recorded.length; i++) {
    const key = recorded.slice(i - 1, i + 1),
      left = pairs.get(key) ?? 0;
    if (left > 0) {
      common++;
      pairs.set(key, left - 1);
    }
  }
  return common >= 0.62 * Math.max(source.length - 1, recorded.length - 1);
}
// Prefer a real word onset whenever the supplied alignment transcribes this
// edition. With translated or unmatched text the edition fractions still apply.
export function alignedBeatFrames(beats, cue, words) {
  const normalize = (s) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
  const starts = new Map();
  let transcript = '';
  for (const w of words) {
    if (typeof w.word !== 'string') return {};
    const text = normalize(w.word);
    if (!text) continue;
    starts.set(transcript.length, w.start);
    transcript += text;
  }
  const source = normalize(cue.text ?? '');
  const exact = transcript === source;
  if (!exact && !similarTranscript(source, transcript)) return {};
  const events = {};
  let cursor = 0;
  for (const beat of beats) {
    const quote = normalize(beat.at);
    if (!quote) continue;
    const i = transcript.indexOf(quote, cursor);
    if (!exact) {
      const at = source.indexOf(quote);
      if (
        quote.length < 2 ||
        at < 0 ||
        at !== source.lastIndexOf(quote) ||
        i !== transcript.indexOf(quote) ||
        i !== transcript.lastIndexOf(quote) ||
        Math.abs(i / transcript.length - at / source.length) > 0.12
      )
        continue;
    }
    if (i < 0) continue;
    cursor = i + quote.length;
    if (starts.has(i))
      events[beat.event] = Math.max(
        0,
        cue.at - cue.trim + Math.round(30 * starts.get(i))
      );
  }
  return events;
}

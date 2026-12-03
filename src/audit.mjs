import { compile } from './timeline.mjs';
import { renderSession } from './browser.mjs';
import { saveJSON } from './io.mjs';

export async function audit(dir, lang, first, end, destination, ratio) {
  const time = await compile(dir, lang);
  end ??= time.frames;
  if (first < 0 || first >= end || end > time.frames)
    throw Error('Invalid audit range');
  const session = await renderSession(dir, time, 640, ratio);
  try {
    const issues = [],
      voice = [],
      events = [];
    if (time.pages)
      for (const p of time.pages)
        for (const c of p.cues) {
          const at = p.start + c.at;
          if (
            c.kind === 'foley' &&
            (c.event || c.relative === 'turn') &&
            at >= first &&
            at < end
          )
            events.push({
              page: p.id,
              cue: c.id,
              frame: at,
              contact: c.event || 'page-turn'
            });
          if (c.text) voice.push([at, at + c.length]);
        }
    let worst = 0,
      prior = first;
    for (const [a, b] of voice) {
      if (b <= first || a >= end) continue;
      worst = Math.max(worst, Math.max(first, a) - prior);
      prior = Math.max(prior, Math.min(end, b));
    }
    worst = Math.max(worst, end - prior);
    for (let f = first; f < end; f += 90)
      issues.push(...(await session.auditFrames(f, Math.min(end, f + 90))));
    const report = {
      language: lang,
      first,
      end,
      framesInspected: end - first,
      geometryFindings: issues,
      anchoredFoley: events,
      maxVoiceGapSeconds: voice.length ? worst / 30 : null,
      checks:
        time.kind === 'book'
          ? [
              'page sweep after fold',
              'moving cast base and head clearance',
              'voice cue timing',
              'bound action and foley offsets'
            ]
          : ['authored opening clearances at every frame'],
      visualReview:
        'Review exported close-ups for facial anatomy, visible hands, art and intentional occlusion. Geometry checks do not classify drawings.'
    };
    if (destination) await saveJSON(destination, report);
    return destination
      ? { report: destination, frames: end - first, findings: issues.length }
      : report;
  } finally {
    await session.close();
  }
}

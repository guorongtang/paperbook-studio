import fs from 'node:fs/promises';
import path from 'node:path';
import {
  freshDir,
  inside,
  readJSON,
  saveJSON,
  exists,
  probe,
  atomic,
  fileHash
} from './io.mjs';
import { nativeJobs, readyNativeFiles } from './cola-audio.mjs';
import { planBeats, readBoard } from './storyboard.mjs';
import { stagePage } from './art.mjs';
import { pageFiles } from './timeline.mjs';
const cast = {
  zh: 'doubao-official-ICL_uranus_zh_female_wenrounvshen_tob',
  en: 'middlewoman-3731593b'
};
function performedNarration(id, line, lang, voice) {
  const chinese = /^zh(?:-|$)/i.test(lang);
  const compact = /^(?:zh|ja|yue)(?:-|$)/i.test(lang);
  const characters = Array.from(line).filter((c) =>
    /[\p{L}\p{N}]/u.test(c)
  ).length;
  const seconds = Math.max(
    2,
    Math.ceil(
      (compact ? characters / 3 : line.trim().split(/\s+/).length / 2) + 0.6
    )
  );
  const end = seconds.toFixed(1) + 's';
  const bed = '[0.0s:' + end + ']';
  const performance = '[0.2s:' + end + ']';
  const voiceDirection = voice
    ? '沿用所选音色，近讲。'
    : '成年女讲述者，中音，嗓音微带气息，近讲。';
  const text = chinese
    ? [
        seconds + ' 秒，普通话，纸书舞台上的故事独白。' + voiceDirection,
        bed + ' 单独人声轨，无音乐、环境声和拟音。',
        performance +
          ' 讲述者像在给身旁的人揭晓意外，句尾收轻，只说引号里的台词：' +
          JSON.stringify(line)
      ].join('\n')
    : [
        seconds +
          ' seconds, language ' +
          lang +
          ', a close-miked storyteller performing a paper theatre scene.',
        voice
          ? 'Use the selected voice.'
          : 'Adult female storyteller, middle register, lightly breathy.',
        bed + ' Isolated voice. No music, ambience or effects.',
        performance +
          ' Confide the surprise to someone nearby, easing off at the end. Speak only the quoted line: ' +
          JSON.stringify(line)
      ].join('\n');
  if (seconds > 360 || text.length > 1400) {
    throw Object.assign(
      Error('Split this story paragraph into shorter pages for Seed Audio 1.5'),
      {
        code: 'AUDIO_SPEC',
        location: id + '.colaAudio.text'
      }
    );
  }
  return {
    mode: 'create',
    text,
    duration_hint: seconds,
    ...(voice ? { voice_ids: [voice] } : {})
  };
}
export function narration(id, text, lang, opts = {}) {
  const native = opts.audio === 'cola';
  const voice = opts.voice ?? (native ? undefined : cast[lang]);
  const cue = {
    id,
    kind: 'voice',
    text,
    file: 'audio/' + lang + '-' + id + '.wav',
    frame: 8
  };
  if (native)
    return { ...cue, colaAudio: performedNarration(id, text, lang, voice) };
  if (!voice)
    throw Error(
      'Supply a speaker for this language in the project specification'
    );
  const direction =
    lang === 'zh'
      ? '轻快、自然的普通话故事旁白。准确朗读以下文字，纯净人声：'
      : lang === 'en'
        ? 'Warm natural storytelling. Say precisely the following, voice only: '
        : 'Perform the following in ' +
          lang +
          ' with a warm storytelling voice. Speak only the supplied line. ';
  const duration = Math.max(
    5,
    Math.min(
      38,
      Math.ceil(
        lang === 'zh' ? text.length / 4 : text.split(/\s+/).length / 2.35
      )
    )
  );
  return {
    ...cue,
    seed: {
      text: direction + text,
      voices: [{ type: 'speaker', id: voice }],
      durationHint: duration
    }
  };
}
export async function createBook(out, opts) {
  if (opts.layout && !['staged', 'bare'].includes(opts.layout))
    throw Error('Choose --layout staged or bare');
  if (opts.storyboard && (!opts.story || opts.layout === 'bare'))
    throw Error('Use --storyboard with a staged story');
  if (opts.audio && !['cola', 'direct'].includes(opts.audio))
    throw Error('Choose --audio cola or direct');
  if (opts.spec && (opts.audio || opts.voice || opts.layout))
    throw Error('Set audio and voices on the cues in the supplied spec');
  if (!!opts.spec === !!opts.story)
    throw Error('Choose --spec book.json or --story story.txt');
  return freshDir(out, async (dir) => {
    let b;
    if (opts.spec) {
      const spec = path.resolve(opts.spec);
      b = await readJSON(spec);
      if (b.kind !== 'book' || b.version !== 1)
        throw Error('Expected v1 authored book');
      const refs = new Set(b.pages.flatMap(pageFiles));
      for (const list of Object.values(b.editions))
        for (const p of list)
          for (const c of p.cues || []) {
            if (
              !c.colaAudio &&
              (!c.seed || (await exists(inside(path.dirname(spec), c.file))))
            )
              refs.add(c.file);
            if (c.alignment) refs.add(c.alignment);
          }
      const sourceDir = path.dirname(spec);
      for (const [language, pages] of Object.entries(b.editions)) {
        if (!pages.some((p) => p.cues?.some((c) => c.colaAudio))) continue;
        for (const job of nativeJobs(sourceDir, b, language))
          if (await exists(job.receipt))
            refs.add(
              path.relative(sourceDir, job.receipt).split(path.sep).join('/')
            );
        for (const file of await readyNativeFiles(sourceDir, b, language))
          refs.add(file);
      }
      const pendingArt = new Set(
        b.pages.flatMap((p) => (p.artBriefs ?? []).map((a) => a.file))
      );
      for (const f of refs) {
        if (pendingArt.has(f) && !(await exists(inside(path.dirname(spec), f))))
          continue;
        const to = inside(dir, f);
        await fs.mkdir(path.dirname(to), { recursive: true });
        await fs.copyFile(inside(path.dirname(spec), f), to);
      }
    } else {
      const txt = await fs.readFile(opts.story, 'utf8'),
        lang = opts.lang || 'zh';
      const paragraphs = txt
        .trim()
        .split(/\n\s*\n/)
        .filter(Boolean);
      if (!paragraphs.length) throw Error('Write one paragraph per page');
      const titles = [];
      const pages = paragraphs.map((paragraph, i) => {
        const lines = paragraph.split('\n'),
          heading = lines[0].startsWith('#')
            ? lines.shift().replace(/^#+\s*/, '')
            : undefined;
        const id = 'p' + (i + 1),
          text = lines.join(' ').trim();
        if (!text) throw Error('Page needs narration after its heading');
        titles.push(heading || String(i + 1));
        return {
          page: id,
          minFrames: 45,
          cues: [narration(id, text, lang, opts)]
        };
      });
      b = {
        version: 1,
        kind: 'book',
        fps: 30,
        title: opts.title || path.parse(opts.story).name,
        pages: pages.map((p, i) => ({
          id: p.page,
          title: titles[i],
          palette: ['lagoon', 'orchard', 'dusk'][i % 3],
          layers: [],
          events: {},
          actions: []
        })),
        editions: { [lang]: pages }
      };
      if (opts.layout !== 'bare') {
        b.binding = 'atlas';
        const board = opts.storyboard
          ? readBoard(await readJSON(opts.storyboard), pages)
          : undefined;
        let priorCast;
        b.pages = b.pages.map((p, i) => {
          const score = pages[i],
            cue = score.cues[0];
          const beats = planBeats(p.id, cue.text, lang, board?.[i].beats);
          const staged = stagePage(
            p,
            beats,
            b.pages[0].id,
            priorCast,
            board?.[i].environment?.trim(),
            board?.[i].backdrop,
            board?.[i].scenery
          );
          priorCast =
            staged.visualBeats.findLast((b) => b.view !== 'detail')?.file ??
            priorCast;
          const fractions = {};
          const hint = cue.colaAudio?.duration_hint ?? cue.seed.durationHint;
          for (const [j, beat] of beats.entries()) {
            const event = staged.visualBeats[j].event;
            if (j > 0) {
              fractions[event] = beat.fraction;
              staged.events[event] =
                cue.frame + Math.round(hint * 30 * beat.fraction);
            }
          }
          score.visualTiming = { cue: cue.id, fractions };
          return staged;
        });
      }
    }
    b.ratio = opts.ratio ?? b.ratio ?? '16:9';
    if (!['16:9', '4:5', '9:16'].includes(b.ratio))
      throw Error('Choose a ratio of 16:9, 4:5 or 9:16');
    await saveJSON(path.join(dir, 'book.json'), b);
  });
}
export async function revise(dir, file, withFile) {
  const b = await readJSON(path.join(dir, 'book.json'));
  const allowed =
    b.kind === 'patience'
      ? Object.keys(
          await readJSON(path.join(dir, 'patience/art/figures.json'))
        ).map((n) => 'patience/art/' + n + '.webp')
      : b.pages.flatMap(pageFiles);
  if (!allowed.includes(file))
    throw Error('Asset is not registered in this project: ' + file);
  const target = inside(dir, file),
    source = path.resolve(withFile);
  if (path.extname(source).toLowerCase() !== path.extname(target).toLowerCase())
    throw Error('Supply the same image format');
  const dim = async (p) => {
    if (path.extname(p) === '.svg') {
      const s = await fs.readFile(p, 'utf8');
      return s.match(/viewBox="([^"]+)"/)?.[1] || s.match(/<svg[^>]+>/)?.[0];
    }
    const v = (await probe(p)).streams[0];
    return v.width + 'x' + v.height;
  };
  if ((await dim(target)) !== (await dim(source)))
    throw Error('Keep the original canvas dimensions and registration');
  const hash = await fileHash(target),
    next = await fileHash(source);
  const backup = path.join(
    dir,
    '.paperbook',
    'revisions',
    hash + path.extname(file)
  );
  await fs.mkdir(path.dirname(backup), { recursive: true });
  if (!(await exists(backup))) await fs.copyFile(target, backup);
  await atomic(target, await fs.readFile(source));
  return { asset: file, prior: hash, current: next, backup };
}

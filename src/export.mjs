import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { compile, pageFiles, sampleAt } from './timeline.mjs';
import {
  root,
  inside,
  exists,
  fileHash,
  digest,
  probe,
  run,
  atomic,
  readJSON
} from './io.mjs';
import { renderSession } from './browser.mjs';

const ff = (args) => run('ffmpeg', ['-v', 'error', '-y', ...args]);
async function loudness(inputs, duration, target) {
  const filter =
    'atrim=duration=' + duration + ',loudnorm=I=' + target + ':TP=-1.5:LRA=11';
  const log = await run(
    'ffmpeg',
    [
      '-nostdin',
      '-hide_banner',
      '-nostats',
      ...inputs,
      '-vn',
      '-sn',
      '-af',
      filter + ':print_format=json',
      '-f',
      'null',
      '-'
    ],
    { captureStderr: true }
  );
  const stats = JSON.parse(
    log.toString().match(/\{\s*"input_i"[\s\S]*?\}/)?.[0] ?? 'null'
  );
  if (!stats) throw Error('FFmpeg did not return loudness measurements');
  const measured = Number(stats.input_i),
    peak = Number(stats.input_tp);
  const normalize = Number.isFinite(measured)
    ? filter +
      ':measured_I=' +
      stats.input_i +
      ':measured_TP=' +
      stats.input_tp +
      ':measured_LRA=' +
      stats.input_lra +
      ':measured_thresh=' +
      stats.input_thresh +
      ':offset=' +
      stats.target_offset +
      ':linear=true'
    : undefined;
  return { measured, peak, normalize };
}
function stamp(frame) {
  const ms = Math.round((frame * 1000) / 30);
  return (
    [
      Math.floor(ms / 3600000),
      Math.floor(ms / 60000) % 60,
      Math.floor(ms / 1000) % 60
    ]
      .map((n) => String(n).padStart(2, '0'))
      .join(':') +
    ',' +
    String(ms % 1000).padStart(3, '0')
  );
}
function captions(items, first, end) {
  return (
    items
      .filter((c) => c.end > first && c.start < end)
      .map(
        (c, i) =>
          i +
          1 +
          '\n' +
          stamp(Math.max(0, c.start - first)) +
          ' --> ' +
          stamp(Math.min(c.end, end) - first) +
          '\n' +
          c.text
      )
      .join('\n\n') + '\n'
  );
}
function parseSrt(s) {
  const f = (v) => {
    const [h, m, sec] = v.replace(',', '.').split(':').map(Number);
    return Math.round((h * 3600 + m * 60 + sec) * 30);
  };
  return s
    .trim()
    .replaceAll('\r', '')
    .split(/\n\n+/)
    .map((block) => {
      const [, time, ...text] = block.split('\n'),
        [a, b] = time.split(' --> ');
      return { start: f(a), end: f(b), text: text.join('\n') };
    });
}
async function mixPage(dir, page, out) {
  const args = ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'],
    filters = [],
    labels = ['[0:a]'];
  const talk = page.cues.filter((c) => ['voice', 'dialogue'].includes(c.kind));
  for (const [i, c] of page.cues.entries()) {
    const bed = ['ambience', 'music'].includes(c.kind);
    if (bed) args.push('-stream_loop', '-1');
    args.push('-i', inside(dir, c.file));
    const len = Math.max(
        1,
        bed ? page.frames - c.at : Math.min(c.length, page.frames - c.at)
      ),
      secs = len / 30;
    const chain = [
      'aresample=48000',
      'aformat=channel_layouts=stereo',
      'atrim=start_sample=' +
        sampleAt(c.trim) +
        ':end_sample=' +
        sampleAt(c.trim + len),
      'asetpts=PTS-STARTPTS',
      'volume=' + c.gain
    ];
    if (bed) {
      chain.push(
        'afade=t=in:d=0.12',
        'afade=t=out:st=' + Math.max(0, secs - 0.18) + ':d=0.18'
      );
      if (c.kind === 'music' && talk.length) {
        const spans = talk
          .map(
            (s) =>
              'between(t,' +
              Math.max(0, (s.at - c.at - 3) / 30) +
              ',' +
              Math.max(0, (s.at + s.length - c.at + 5) / 30) +
              ')'
          )
          .join('+');
        chain.push("volume='if(gt(" + spans + ",0),0.52,1)':eval=frame");
      }
    }
    chain.push('adelay=' + sampleAt(c.at) + 'S:all=1');
    filters.push('[' + (i + 1) + ':a]' + chain.join(',') + '[a' + i + ']');
    labels.push('[a' + i + ']');
  }
  filters.push(
    labels.join('') +
      'amix=inputs=' +
      labels.length +
      ':duration=first:normalize=0,alimiter=limit=0.91:latency=true,atrim=end_sample=' +
      sampleAt(page.frames) +
      '[mix]'
  );
  await ff([
    ...args,
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[mix]',
    '-t',
    String(page.frames / 30),
    '-c:a',
    'pcm_s16le',
    out
  ]);
}
async function fingerprintTree(dir, relative, skip = new Set()) {
  const rows = [];
  async function walk(sub) {
    for (const entry of (
      await fs.readdir(path.join(dir, sub), { withFileTypes: true })
    ).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = path.join(sub, entry.name);
      if (entry.isDirectory()) await walk(rel);
      else if (entry.isFile() && !skip.has(rel.split(path.sep).join('/')))
        rows.push([rel, await fileHash(path.join(dir, rel))]);
    }
  }
  for (const sub of relative) await walk(sub);
  return digest(JSON.stringify(rows));
}
export async function verify(file, count, deep = false) {
  const data = await probe(file),
    v = data.streams.find((x) => x.codec_type === 'video'),
    a = data.streams.find((x) => x.codec_type === 'audio');
  if (
    !v ||
    !a ||
    v.avg_frame_rate !== '30/1' ||
    Number(a.sample_rate) !== 48000 ||
    a.channels !== 2 ||
    (count && Number(v.nb_frames) !== count) ||
    Math.abs(Number(a.duration) - Number(v.duration)) > 0.05
  )
    throw Error(
      'Output stream verification failed: ' +
        JSON.stringify({
          frames: v?.nb_frames,
          fps: v?.avg_frame_rate,
          video: v?.duration,
          audio: a?.duration,
          expected: count
        })
    );
  if (deep)
    await run('ffmpeg', [
      '-v',
      'error',
      '-xerror',
      '-i',
      file,
      '-map',
      '0:v',
      '-map',
      '0:a',
      '-f',
      'null',
      '-'
    ]);
  return {
    file,
    frames: Number(v.nb_frames),
    duration: Number(v.duration),
    width: v.width,
    height: v.height,
    sampleRate: 48000,
    channels: 2,
    subtitles: data.streams.some((x) => x.codec_type === 'subtitle'),
    decoded: deep
  };
}
export async function exportFilm(dir, lang, opt = {}) {
  const t = await compile(dir, lang),
    first = opt.first ?? 0,
    end = opt.end ?? t.frames,
    ratio = opt.ratio ?? t.ratio ?? '16:9',
    width = opt.width ?? (ratio === '16:9' ? 1920 : 1080);
  if (
    !(
      Number.isInteger(first) &&
      Number.isInteger(end) &&
      first >= 0 &&
      end <= t.frames &&
      first < end
    )
  )
    throw Error('Requested range outside edition of ' + t.frames + ' frames');
  const lufs = opt.lufs ?? (t.kind === 'book' ? -14.4 : undefined);
  if (lufs !== undefined && (!Number.isFinite(lufs) || lufs < -70 || lufs > -5))
    throw Error('Choose an integrated loudness target from -70 to -5 LUFS');
  if (opt.profile && !['web', 'master'].includes(opt.profile))
    throw Error('Choose web or master');
  if (![512, 640, 720, 960, 1080, 1280, 1920].includes(width))
    throw Error('Choose width 512, 640, 720, 960, 1080, 1280 or 1920');
  const out = path.resolve(
    opt.out ?? path.join(dir, 'exports', lang + '-' + Date.now() + '.mp4')
  );
  if (await exists(out)) throw Error('Output already exists: ' + out);
  await fs.mkdir(path.dirname(out), { recursive: true });
  const tmp = await fs.mkdtemp(path.join(path.dirname(out), '.render-'));
  const store = path.join(dir, '.paperbook', 'renders');
  await fs.mkdir(store, { recursive: true });
  let session;
  const getSession = async () =>
    (session ??= await renderSession(dir, t, width, ratio));
  try {
    const segments = [],
      audio = [],
      items = [];
    let legacyAudio,
      hit = 0;
    const code = digest(
      (await fingerprintTree(root, ['stage'])) +
        (await fileHash(path.join(root, 'src/browser.mjs')))
    );
    const castFiles = new Set();
    if (t.kind === 'patience') {
      const tracked = new Set(
        t.trace.flatMap((f) => f.actors.map((a) => a.name))
      );
      for (const name of tracked)
        if (/^talk_/.test(name))
          castFiles.add('patience/art/' + name + '.webp');
    }
    const base =
      t.kind === 'patience'
        ? await fingerprintTree(
            dir,
            ['patience/art', 'patience/src', 'remake', 'vendor', 'folio'],
            castFiles
          )
        : code;
    const cuts =
      t.kind === 'book'
        ? t.pages
        : Array.from({ length: Math.ceil(t.frames / 300) }, (_, i) => ({
            start: i * 300,
            frames: Math.min(300, t.frames - i * 300)
          }));
    for (const [i, p] of cuts.entries()) {
      const a = Math.max(p.start, first),
        b = Math.min(end, p.start + p.frames);
      if (a >= b) continue;
      const frames = t.kind === 'patience' ? t.trace.slice(a, b) : [];
      const files =
        t.kind === 'book'
          ? [
              ...new Set(
                [
                  ...pageFiles(p),
                  p.nextPrint?.floor,
                  p.nextPrint?.verso,
                  ...(p.nextPrint?.arrival
                    ? pageFiles(p.nextPrint.arrival)
                    : [])
                ].filter(Boolean)
              )
            ]
          : frames.some((f) => f.phase)
            ? [...castFiles]
            : [
                ...new Set(
                  frames.flatMap((f) =>
                    f.actors
                      .map((a) => 'patience/art/' + a.name + '.webp')
                      .filter((n) => castFiles.has(n))
                  )
                )
              ];
      const art = await Promise.all(files.map((f) => fileHash(inside(dir, f))));
      const visual =
        t.kind === 'book'
          ? {
              ...p,
              cues: p.cues
                .filter((c) => c.actor)
                .map((c) => ({
                  actor: c.actor,
                  at: c.at,
                  length: c.length,
                  mouth: c.mouth
                }))
            }
          : p;
      const key = digest(
        JSON.stringify([
          base,
          code,
          lang,
          width,
          ratio,
          t.binding,
          i,
          a,
          b,
          visual,
          files,
          art
        ])
      );
      const clip = path.join(store, key + '.mp4');
      if (!(await exists(clip))) {
        const work = path.join(tmp, 'picture.mp4');
        await (await getSession()).picture(a, b, work);
        if (Number((await probe(work)).streams[0].nb_frames) !== b - a)
          throw Error('Picture frame count mismatch');
        await fs.rename(work, clip);
      } else hit++;
      const local = 'part-' + i + '.mp4';
      await fs.copyFile(
        clip,
        path.join(tmp, local),
        fs.constants.COPYFILE_FICLONE
      );
      segments.push(local);
      if (t.kind === 'book') {
        const wav = 'sound-' + i + '.wav',
          full = path.join(tmp, 'full.wav');
        await mixPage(dir, p, full);
        await ff([
          '-i',
          full,
          '-af',
          'atrim=start_sample=' +
            sampleAt(a - p.start) +
            ':end_sample=' +
            sampleAt(b - p.start) +
            ',asetpts=PTS-STARTPTS',
          path.join(tmp, wav)
        ]);
        audio.push(wav);
        items.push(
          ...p.cues
            .filter((c) => c.text)
            .map((c) => ({
              start: p.start + c.at,
              end: p.start + c.at + c.length,
              text: c.text
            }))
        );
      }
    }
    if (t.kind === 'patience') {
      legacyAudio = inside(dir, 'sound/' + lang + '.m4a');
      items.push(
        ...parseSrt(
          await fs.readFile(inside(dir, 'sound/' + lang + '.srt'), 'utf8')
        )
      );
    }
    const list = async (name, parts) => {
      const f = path.join(tmp, name);
      await fs.writeFile(f, parts.map((s) => "file '" + s + "'").join('\n'));
      return f;
    };
    const args = [
      '-f',
      'concat',
      '-safe',
      '1',
      '-i',
      await list('picture.ffconcat', segments)
    ];
    const soundInput = legacyAudio
      ? ['-ss', String(first / 30), '-i', legacyAudio]
      : [
          '-f',
          'concat',
          '-safe',
          '1',
          '-i',
          await list('sound.ffconcat', audio)
        ];
    args.push(...soundInput);
    const duration = (end - first) / 30;
    const normal =
      lufs === undefined
        ? undefined
        : await loudness(soundInput, duration, lufs);
    const subs = captions(items, first, end),
      hasSub = !!subs.trim();
    if (hasSub) {
      await fs.writeFile(path.join(tmp, 'subs.srt'), subs);
      args.push('-i', path.join(tmp, 'subs.srt'));
    }
    args.push('-map', '0:v', '-map', '1:a');
    if (hasSub)
      args.push(
        '-map',
        '2:s',
        '-c:s',
        'mov_text',
        '-metadata:s:s:0',
        'language=' +
          ({
            zh: 'zho',
            en: 'eng',
            ja: 'jpn',
            ko: 'kor',
            fr: 'fra',
            de: 'deu',
            es: 'spa',
            it: 'ita',
            pt: 'por',
            ru: 'rus'
          }[lang.split('-')[0]] ?? 'und')
      );
    const result = path.join(tmp, 'final.mp4');
    const audioCodec =
      legacyAudio && lufs === undefined && first === 0 && end === t.frames
        ? ['-c:a', 'copy']
        : ['-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '256k'];
    args.push(
      ...(opt.profile === 'web'
        ? [
            '-c:v',
            'libx264',
            '-crf',
            '22',
            '-preset',
            'fast',
            '-pix_fmt',
            'yuv420p'
          ]
        : ['-c:v', 'copy']),
      ...(normal?.normalize ? ['-af', normal.normalize] : []),
      ...audioCodec,
      '-t',
      String((end - first) / 30),
      '-movflags',
      '+faststart',
      result
    );
    await ff(args);
    const report = await verify(result, end - first, !!opt.deep);
    if (normal) {
      const measured = await loudness(['-i', result], duration, lufs);
      report.loudness = {
        targetLUFS: lufs,
        integratedLUFS: measured.measured,
        truePeakDBTP: measured.peak
      };
    }
    if (hasSub) await atomic(out + '.srt', subs);
    await fs.rename(result, out);
    return {
      ...report,
      file: out,
      cachedSegments: hit,
      segments: segments.length
    };
  } finally {
    await session?.close();
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

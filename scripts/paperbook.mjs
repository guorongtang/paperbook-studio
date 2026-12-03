#!/usr/bin/env node
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import {
  root,
  readJSON,
  saveJSON,
  exists,
  run,
  frameOf,
  probe,
  locked
} from '../src/io.mjs';
import { exampleAsset, cloneExample, cloneSpread } from '../src/release.mjs';
import { createBook, revise } from '../src/author.mjs';
import { compile, locate } from '../src/timeline.mjs';
import { audit } from '../src/audit.mjs';
import { visualCoverage } from '../src/visual-coverage.mjs';
import { record, seedCredential } from '../src/seed.mjs';
import { exportFilm, verify } from '../src/export.mjs';
import { artNext, artImport } from '../src/art.mjs';
import { audioNext, audioDispatch, audioResult } from '../src/cola-audio.mjs';
import { renderSession } from '../src/browser.mjs';

const keys = [
  'audio',
  'voice',
  'ratio',
  'layout',
  'file-id',
  'page',
  'lufs',
  'profile',
  'seconds',
  'job',
  'task',
  'project',
  'out',
  'lang',
  'story',
  'storyboard',
  'spec',
  'title',
  'at',
  'from',
  'to',
  'width',
  'asset',
  'with',
  'file',
  'frames',
  'kind'
];
const help = {
  tool: 'paperbook-studio',
  commands: {
    doctor:
      'Check local prerequisites. --deep encodes and decodes a short H.264 clip at the selected --width and --ratio',
    setup: 'Install locked renderer dependencies in the skill directory',
    example:
      'example patience --kind zh|en|preview|spread-wide|spread-portrait [--open]; use --kind project --out new-directory for an editable copy; --kind spread for the two-page generic book',
    new: '--out new-project --story story.txt [--ratio 16:9|9:16|4:5] [--lang zh] [--storyboard beats.json] [--layout staged|bare] [--audio cola|direct] [--voice speaker-id] OR --spec path/to/book.json',
    'art-next':
      '--project book [--ready] — next drawing or all independent image calls',
    'art-import':
      '--project book --asset registered.png --with saved-image [--file-id cloudFileId]',
    'audio-next':
      '--project book [--lang zh] — next native gen_audio call or completed edition',
    'audio-dispatch':
      '--project book --job key after quote confirmation [--unsent | --requote | --skip-estimate]',
    'audio-result':
      '--project book --job key --file tool-result.txt OR --task task_id',
    record: '--project book --lang zh',
    edition: '--project book --lang en --file edition-pages.json',
    audit:
      '--project book --lang zh [--from seconds --to seconds] [--ratio 16:9|9:16|4:5] [--out report.json]',
    inspect: '--project book --lang zh [--at 02:43]',
    guide:
      '--project book --page id [--seconds 4..360] --out guide.mp4 [--lock-timing] [--width 640] [--ratio 9:16]',
    still: '--project book --at 02:43 --out frame.png',
    revise:
      '--project book --asset relative/image.webp --with replacement.webp',
    render:
      '--project book --lang zh [--from 02:42 --to 02:44] [--width 1920] [--ratio 16:9|9:16|4:5] [--profile web|master] [--lufs=-14.4] [--out movie.mp4] [--deep]',
    verify: '--file movie.mp4 [--frames 9000] [--deep]',
    review:
      '--file movie.mp4 --out contact-sheet.jpg [--from seconds --to seconds]',
    play: '--file movie.mp4'
  }
};
async function open(file) {
  const [bin, argv] =
    process.platform === 'darwin'
      ? ['open', [file]]
      : process.platform === 'win32'
        ? ['explorer.exe', [file]]
        : ['xdg-open', [file]];
  await new Promise((resolve, reject) => {
    const p = spawn(bin, argv, { detached: true, stdio: 'ignore' });
    p.once('error', reject);
    p.once('spawn', () => {
      p.unref();
      resolve();
    });
  });
  return { opened: file };
}
async function main() {
  const args = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries([
      ...keys.map((k) => [k, { type: 'string' }]),
      ...[
        'open',
        'deep',
        'help',
        'unsent',
        'ready',
        'requote',
        'skip-estimate',
        'lock-timing'
      ].map((k) => [k, { type: 'boolean' }])
    ])
  });
  const [cmd, name] = args.positionals;
  const o = args.values;
  const need = (k) => {
    if (!o[k]) throw Error('Supply --' + k);
    return o[k];
  };
  const lang = o.lang ?? 'zh',
    dir = path.resolve(o.project ?? '.');
  if (!cmd || cmd === 'help' || o.help) return help;
  if (cmd === 'setup') {
    await run(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['ci', '--ignore-scripts', '--no-fund', '--no-audit'],
      { cwd: root, ...(process.platform === 'win32' ? { shell: true } : {}) }
    );
    return { ready: true };
  }
  if (cmd === 'doctor') {
    const checks = {
      node: process.version,
      seedAudio: (await seedCredential()).source
    };
    for (const bin of ['ffmpeg', 'ffprobe', 'tar'])
      try {
        const v = await run(bin, [bin === 'tar' ? '--version' : '-version']);
        checks[bin] = v.toString().split('\n')[0];
      } catch {
        checks[bin] = 'missing';
      }
    try {
      const { chromium } = await import('playwright-core');
      checks.renderer = 'installed';
      const paths = [
        process.env.PAPERBOOK_CHROME,
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        process.env.PROGRAMFILES &&
          path.join(
            process.env.PROGRAMFILES,
            'Google/Chrome/Application/chrome.exe'
          ),
        chromium.executablePath()
      ].filter(Boolean);
      checks.chrome = 'missing';
      for (const c of paths)
        if (await exists(c)) {
          checks.chrome = c;
          break;
        }
    } catch {
      checks.renderer = 'run setup';
    }
    if (o.deep && checks.renderer === 'installed') {
      const temp = await fs.mkdtemp(
        path.join(os.tmpdir(), 'paperbook-doctor-')
      );
      let session;
      try {
        const width = Number(o.width ?? 1280);
        const tl = {
          kind: 'book',
          lang: 'zh',
          frames: 6,
          pages: [
            {
              id: 'probe',
              title: '',
              start: 0,
              events: {},
              layers: [],
              cues: [],
              body: 5,
              turn: 1,
              frames: 6
            }
          ]
        };
        session = await renderSession(temp, tl, width, o.ratio);
        const file = path.join(temp, 'probe.mp4'),
          started = performance.now();
        const encoder = await session.picture(0, 6, file);
        await run('ffmpeg', [
          '-v',
          'error',
          '-xerror',
          '-i',
          file,
          '-f',
          'null',
          '-'
        ]);
        const track = (await probe(file)).streams[0];
        if (Number(track.nb_frames) !== 6)
          throw Error('Codec probe lost frames');
        checks.encoder = {
          path: encoder,
          width: track.width,
          height: track.height,
          frames: 6,
          elapsedMs: Math.round(performance.now() - started)
        };
      } finally {
        await session?.close();
        await fs.rm(temp, { recursive: true, force: true });
      }
    }
    return checks;
  }
  if (cmd === 'example') {
    if (name === 'patience' && o.kind === 'spread')
      return { project: await cloneSpread(need('out')) };
    if (o.kind === 'project')
      return { project: await cloneExample(name, need('out')) };
    const file = await exampleAsset(name, o.kind || lang);
    return o.open ? open(file) : { file };
  }
  if (cmd === 'new') {
    const project = await createBook(need('out'), o);
    if (!o.story || o.layout === 'bare') return { project };
    const book = await readJSON(path.join(project, 'book.json'));
    return {
      project,
      storyboard: book.pages.map((page, i) => {
        const cue = book.editions[lang][i].cues[0];
        const seconds = cue.colaAudio?.duration_hint ?? cue.seed.durationHint;
        const body = cue.frame + seconds * book.fps;
        const coverage = visualCoverage({ ...page, start: 0, body }, 0, body);
        return {
          page: page.id,
          beats: page.visualBeats,
          estimatedLongHolds: coverage.longHolds.filter(
            (hold) => !hold.intentional
          )
        };
      }),
      next: 'Review the quoted story moments, then generate each registered drawing with art-next and art-import.'
    };
  }
  if (cmd === 'play') {
    const file = path.resolve(need('file'));
    await fs.access(file);
    return open(file);
  }
  if (cmd === 'verify')
    return verify(
      path.resolve(need('file')),
      o.frames === undefined ? undefined : Number(o.frames),
      o.deep
    );
  if (cmd === 'review') {
    const input = path.resolve(need('file')),
      out = path.resolve(need('out'));
    if (await exists(out)) throw Error('Output exists');
    const v = await verify(input);
    const a = frameOf(o.from || '0'),
      b = o.to ? frameOf(o.to) : v.frames;
    if (b <= a || b > v.frames) throw Error('Invalid range');
    await run('ffmpeg', [
      '-v',
      'error',
      '-ss',
      String(a / 30),
      '-i',
      input,
      '-vf',
      'trim=end_frame=' +
        (b - a) +
        ',select=not(mod(n\\,' +
        Math.max(1, Math.floor((b - a) / 12)) +
        ')),scale=320:-2,tile=4x3',
      '-frames:v',
      '1',
      out
    ]);
    return { sheet: out, fromFrame: a, toFrame: b };
  }
  if (
    ![
      'art-next',
      'art-import',
      'audio-next',
      'audio-dispatch',
      'audio-result',
      'guide',
      'edition',
      'audit',
      'record',
      'inspect',
      'still',
      'revise',
      'render'
    ].includes(cmd)
  )
    throw Error('Unknown command ' + cmd);
  await fs.access(path.join(dir, 'book.json'));
  const work = async () => {
    if (cmd.startsWith('art-')) {
      const book = await readJSON(path.join(dir, 'book.json'));
      return cmd === 'art-next'
        ? artNext(dir, book, o.ready)
        : artImport(dir, book, need('asset'), need('with'), o['file-id']);
    }
    if (cmd.startsWith('audio-')) {
      const book = await readJSON(path.join(dir, 'book.json'));
      if (cmd === 'audio-next') return audioNext(dir, book, lang);
      const job = need('job');
      if (cmd === 'audio-dispatch')
        return audioDispatch(dir, book, lang, job, o);
      if (!o.task && !o.file)
        throw Error('Supply a Cola --file result or --task ID');
      return audioResult(
        dir,
        book,
        lang,
        job,
        o.file && (await fs.readFile(o.file, 'utf8')),
        o.task
      );
    }
    if (cmd === 'guide') {
      const timeline = await compile(dir, lang, {
        page: need('page'),
        frames:
          o.seconds === undefined
            ? undefined
            : Math.round(Number(o.seconds) * 30)
      });
      const frames = timeline.frames;
      const out = path.resolve(need('out'));
      if (await exists(out)) throw Error('Output exists');
      await fs.mkdir(path.dirname(out), { recursive: true });
      const tmp = await fs.mkdtemp(path.join(path.dirname(out), '.guide-'));
      try {
        const session = await renderSession(
          dir,
          timeline,
          Number(o.width || 640),
          o.ratio
        );
        const work = path.join(tmp, 'guide.mp4');
        try {
          await session.picture(0, frames, work);
        } finally {
          await session.close();
        }
        await fs.rename(work, out);
      } finally {
        await fs.rm(tmp, { recursive: true, force: true });
      }
      if (o['lock-timing']) {
        const bookFile = path.join(dir, 'book.json');
        const book = await readJSON(bookFile);
        const page = timeline.pages[0];
        book.editions[lang].find((p) => p.page === page.id).pictureGuide = {
          frames,
          turn: page.turn,
          events: page.events
        };
        await saveJSON(bookFile, book);
      }
      return {
        file: out,
        frames,
        seconds: frames / 30,
        events: timeline.pages[0].events,
        audio: false
      };
    }
    if (cmd === 'audit')
      return audit(
        dir,
        lang,
        o.from ? frameOf(o.from) : 0,
        o.to ? frameOf(o.to) : undefined,
        o.out,
        o.ratio
      );
    if (cmd === 'edition') {
      const b = await readJSON(path.join(dir, 'book.json')),
        pages = await readJSON(need('file'));
      if (
        b.kind !== 'book' ||
        !Array.isArray(pages) ||
        pages.length !== b.pages.length ||
        pages.some((p, i) => p.page !== b.pages[i].id || !Array.isArray(p.cues))
      )
        throw Error(
          'Edition must contain a score for each page, in book order'
        );
      if (b.editions[lang])
        throw Error('Edition exists; edit its score in book.json');
      b.editions[lang] = pages;
      await saveJSON(path.join(dir, 'book.json'), b);
      return { edition: lang, pages: pages.length };
    }
    if (cmd === 'record')
      return record(dir, await readJSON(path.join(dir, 'book.json')), lang);
    if (cmd === 'revise') return revise(dir, need('asset'), need('with'));
    if (cmd === 'render')
      return exportFilm(dir, lang, {
        first: o.from ? frameOf(o.from) : undefined,
        end: o.to ? frameOf(o.to) : undefined,
        ratio: o.ratio,
        profile: o.profile,
        lufs: o.lufs === undefined ? undefined : Number(o.lufs),
        width: o.width ? Number(o.width) : undefined,
        out: o.out,
        deep: o.deep
      });
    const timeline = await compile(dir, lang);
    if (cmd === 'inspect') {
      if (o.at !== undefined) return locate(timeline, frameOf(o.at));
      return {
        kind: timeline.kind,
        lang,
        frames: timeline.frames,
        pages: timeline.pages?.map((p) => ({
          page: p.id,
          start: p.start,
          frames: p.frames,
          events: p.events,
          cues: p.cues.map((c) => ({ id: c.id, at: c.at, length: c.length }))
        }))
      };
    }
    const frame = frameOf(need('at'));
    locate(timeline, frame);
    const out = path.resolve(need('out'));
    if (await exists(out)) throw Error('Output exists');
    const session = await renderSession(
      dir,
      timeline,
      Number(o.width || 1280),
      o.ratio
    );
    try {
      await session.still(frame, out);
    } finally {
      await session.close();
    }
    return { file: out, frame };
  };
  return locked(path.join(dir, '.paperbook', 'active.lock'), work);
}
try {
  console.log(JSON.stringify(await main(), null, 2));
} catch (e) {
  console.error(
    JSON.stringify({
      error: e.message,
      code: e.code ?? 'PAPERBOOK_ERROR',
      location: e.location
    })
  );
  process.exitCode = 1;
}

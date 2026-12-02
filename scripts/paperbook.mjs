#!/usr/bin/env node
import path from 'node:path';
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
  locked
} from '../src/io.mjs';
import { exampleAsset, cloneExample } from '../src/release.mjs';
import { createBook, revise } from '../src/author.mjs';
import { compile, locate } from '../src/timeline.mjs';
import { audit } from '../src/audit.mjs';
import { record } from '../src/seed.mjs';
import { exportFilm, verify } from '../src/export.mjs';
import { renderSession } from '../src/browser.mjs';

const keys = [
  'project',
  'out',
  'lang',
  'story',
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
const args = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries([
    ...keys.map((k) => [k, { type: 'string' }]),
    ...['open', 'deep', 'help'].map((k) => [k, { type: 'boolean' }])
  ])
});
const [cmd, name] = args.positionals,
  o = args.values,
  lang = o.lang ?? 'zh',
  dir = path.resolve(o.project ?? '.');
const need = (k) => {
  if (!o[k]) throw Error('Supply --' + k);
  return o[k];
};
const help = {
  tool: 'paperbook-studio',
  commands: {
    doctor: 'Check local rendering and audio prerequisites',
    setup: 'Install locked renderer dependencies in the skill directory',
    example:
      'example patience|river-post --kind zh|en|preview [--open]; use --kind project --out new-directory for an editable copy',
    new: '--out new-project --story story.txt [--lang zh] OR --spec path/to/book.json',
    record: '--project book --lang zh',
    edition: '--project book --lang en --file edition-pages.json',
    audit:
      '--project book --lang zh [--from seconds --to seconds] [--out report.json]',
    inspect: '--project book --lang zh [--at 02:43]',
    still: '--project book --at 02:43 --out frame.png',
    revise:
      '--project book --asset relative/image.webp --with replacement.webp',
    render:
      '--project book --lang zh [--from 02:42 --to 02:44] [--width 1920] [--out movie.mp4] [--deep]',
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
      seedAudio: process.env.LISTENHUB_API_KEY
        ? 'configured'
        : 'optional credential missing'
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
    return checks;
  }
  if (cmd === 'example') {
    if (o.kind === 'project')
      return { project: await cloneExample(name, need('out')) };
    const file = await exampleAsset(name, o.kind || lang);
    return o.open ? open(file) : { file };
  }
  if (cmd === 'new') return { project: await createBook(need('out'), o) };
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
    if (cmd === 'audit')
      return audit(
        dir,
        lang,
        o.from ? frameOf(o.from) : 0,
        o.to ? frameOf(o.to) : undefined,
        o.out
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
    const session = await renderSession(dir, timeline, Number(o.width || 1280));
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
  console.error(JSON.stringify({ error: e.message }));
  process.exitCode = 1;
}

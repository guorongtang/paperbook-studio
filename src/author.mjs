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
import { layerFiles } from './timeline.mjs';
const cast = {
  zh: 'doubao-official-ICL_uranus_zh_female_wenrounvshen_tob',
  en: 'middlewoman-3731593b'
};
export function narration(id, text, lang) {
  const voice = cast[lang];
  if (!voice)
    throw Error(
      'Supply a speaker for this language in the project specification'
    );
  const direction =
    lang === 'zh'
      ? '轻快、自然的普通话故事旁白。准确朗读以下文字，纯净人声：'
      : 'Warm natural storytelling. Say precisely the following, voice only: ';
  return {
    id,
    kind: 'voice',
    text,
    file: 'audio/' + lang + '-' + id + '.wav',
    frame: 8,
    seed: {
      text: direction + text,
      voices: [{ type: 'speaker', id: voice }],
      durationHint: Math.max(
        5,
        Math.min(
          38,
          Math.ceil(
            lang === 'zh' ? text.length / 4 : text.split(/\s+/).length / 2.35
          )
        )
      )
    }
  };
}
export async function createBook(out, opts) {
  if (!!opts.spec === !!opts.story)
    throw Error('Choose --spec book.json or --story story.txt');
  return freshDir(out, async (dir) => {
    let b;
    if (opts.spec) {
      const spec = path.resolve(opts.spec);
      b = await readJSON(spec);
      if (b.kind !== 'book' || b.version !== 1)
        throw Error('Expected v1 authored book');
      const refs = new Set(
        b.pages.flatMap((p) => p.layers || []).flatMap(layerFiles)
      );
      for (const list of Object.values(b.editions))
        for (const p of list)
          for (const c of p.cues || []) {
            if (!c.seed || (await exists(inside(path.dirname(spec), c.file))))
              refs.add(c.file);
            if (c.alignment) refs.add(c.alignment);
          }
      for (const f of refs) {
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
        return { page: id, minFrames: 45, cues: [narration(id, text, lang)] };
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
    }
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
      : b.pages.flatMap((p) => p.layers || []).flatMap(layerFiles);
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

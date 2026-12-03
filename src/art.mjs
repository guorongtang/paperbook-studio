import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  exists,
  inside,
  probe,
  run,
  atomic,
  readJSON,
  saveJSON
} from './io.mjs';

export function stagePage(page, story, firstPageId = page.id) {
  const dir = 'art/' + page.id + '/';
  const primer =
    'Hand-cut illustrated paper for a real hinged pop-up book, inked contours, printed matte pigment and fine paper grain. Match supplied character and style references. Story beat: ' +
    story;
  const job = (name, role, instruction, ratio, reference) => ({
    file: dir + name + '.png',
    role,
    ratio,
    reference,
    prompt: primer + '\n' + instruction
  });
  const assets = [
    job(
      'setting',
      'backdrop',
      'One panoramic distant skyline or interior silhouette for this setting. Front view, bottom flush to page, clear transparent sky outside its contour. Omit the cast, lettering and book itself.',
      '16:9'
    ),
    job(
      'ground',
      'floor',
      'Overhead printed ground texture matching this scene. Edge-to-edge terrain, even light, without people, perspective or page folds.',
      '16:9'
    ),
    job(
      'before',
      'pose',
      'The entire character or interacting pair immediately before the main action. Include every visible hand and the whole prop in one cutout. Transparent background, isolated silhouette with a small clear margin and a flat mounting baseline.',
      '1:1'
    ),
    job(
      'after',
      'pose',
      'The same subject just after the main visible action, complete held prop and hands on one cutout. Preserve costume, face, print scale, footing and canvas registration of the before pose. Transparent background.',
      '1:1',
      dir + 'before.png'
    )
  ];
  const studio = 'art/' + firstPageId + '/studio.png';
  const set = {
    backdrop: assets[0].file,
    floor: assets[1].file,
    studio,
    label: false
  };
  if (page.id === firstPageId) {
    assets.push(
      job(
        'studio',
        'studio',
        'One wide, softly lit workshop interior behind a tabletop theatre. Warm and subdued, out of focus, frontal view, opaque full bleed. Leave the lower half quiet. Omit tabletop, people, lettering, stage and book.',
        '16:9'
      )
    );
  } else {
    const verso = job(
      'verso',
      'verso',
      'Design an opaque, full-bleed chapter endpaper to print on the reverse of the turning leaf. Feature one recognizable story object as an engraved motif, with restrained border details. A single flat print seen straight on, without lettering, perspective, cast or book mockup.',
      '1:1'
    );
    assets.push(verso);
    set.verso = verso.file;
  }
  return {
    ...page,
    events: { arrive: 0, act: 36 },
    layers: [
      {
        id: 'cast',
        file: assets[2].file,
        height: 2.05,
        x: 0.15,
        z: 0.45,
        poses: [{ event: 'act', file: assets[3].file }]
      }
    ],
    set,
    shots: [
      { event: 'arrive', subject: 'cast', span: 3.6, subjectWidth: 4.3 },
      { event: 'act', subject: 'cast', span: 2.55, subjectWidth: 2.8 }
    ],
    artBriefs: assets
  };
}
const briefs = (book) => (book.pages ?? []).flatMap((p) => p.artBriefs ?? []);
const refIndex = (dir) => path.join(dir, '.paperbook', 'art-references.json');
export async function artNext(dir, book) {
  const index = refIndex(dir),
    ids = (await exists(index)) ? await readJSON(index) : {};
  for (const asset of briefs(book)) {
    if (await exists(inside(dir, asset.file))) continue;
    const prompt = inside(dir, '.paperbook/prompts/' + asset.file + '.txt');
    await atomic(prompt, asset.prompt);
    const refs = [
      ...new Set(
        [...(book.artReferences ?? []), ids[asset.reference]].filter(Boolean)
      )
    ];
    return {
      asset: asset.file,
      role: asset.role,
      reference: asset.reference,
      call: {
        name: 'gen_image',
        arguments: {
          action: 'generate_image',
          prompt_file: prompt,
          ratio: asset.ratio,
          filename: asset.file.replace(/\.png$/, '').replaceAll('/', '-'),
          ...(refs.length ? { reference_images: refs } : {})
        }
      },
      next: 'Inspect the saved image, then use art-import with its local path. Keep identities consistent with the supplied character references.'
    };
  }
  return { stage: 'complete', assets: briefs(book).length };
}
export async function artImport(dir, book, file, source, cloudId) {
  const spec = briefs(book).find((a) => a.file === file);
  if (!spec) throw Error('Select a registered art brief from art-next');
  if (cloudId && !/^[a-f0-9]{32}$/i.test(cloudId))
    throw Error('Expected a Cola cloud fileId');
  const dest = inside(dir, file);
  if (await exists(dest))
    throw Error('Drawing exists. Use revise to keep its previous version.');
  const stream = (await probe(source)).streams.find(
    (s) => s.codec_type === 'video'
  );
  if (!stream || stream.width < 128 || stream.height < 128)
    throw Error('Supply an illustration at least 128 pixels on each side');
  if (!['floor', 'studio', 'verso'].includes(spec.role)) {
    const alpha = await run('ffmpeg', [
      '-v',
      'error',
      '-i',
      source,
      '-vf',
      'format=rgba,alphaextract,scale=96:96',
      '-frames:v',
      '1',
      '-pix_fmt',
      'gray',
      '-f',
      'rawvideo',
      '-'
    ]);
    if (Math.min(...alpha) > 20 || Math.max(...alpha) < 220)
      throw Error(
        'This cutout needs both a transparent exterior and a visible printed interior'
      );
  }
  await fs.mkdir(path.dirname(dest), { recursive: true });
  const tmp = dest + '.' + randomUUID() + '.png';
  try {
    await run('ffmpeg', [
      '-v',
      'error',
      '-i',
      source,
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgba',
      tmp
    ]);
    if (cloudId) {
      const index = refIndex(dir),
        ids = (await exists(index)) ? await readJSON(index) : {};
      ids[file] = cloudId;
      await saveJSON(index, ids);
    }
    await fs.rename(tmp, dest);
  } finally {
    await fs.rm(tmp, { force: true });
  }
  return { asset: file };
}

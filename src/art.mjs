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

import { views } from './storyboard.mjs';
import { cutoutMatte, removeBacking } from './matte.mjs';

const cutoutRole = (role) =>
  !['floor', 'studio', 'verso', 'panel'].includes(role);
const storyPiece = (role) => ['pose', 'insert'].includes(role);
const paperStyle =
  'Hand-cut illustrated paper, inked contours, matte pigment and fine paper grain.';
const legacyPagePrompt =
  /^Hand-cut illustrated paper for a real hinged pop-up book, inked contours, printed matte pigment and fine paper grain\. Match the paper style and keep recurring subjects consistent with supplied references\. Page context: [^\n]*\n/;
const skylineBacking =
  'For delivery, fill the empty sky above the cut edge with flat vivid magenta (#ff00ff), all the way to the top corners. Run the printed scenery flush to the lower and side edges.';
const backingDirection =
  'Delivery backing for this generation: paint the silhouette on one solid vivid magenta (#ff00ff) key field extending to every edge. The importer creates transparency from this field. Use this reserved colour only outside the piece and in openings. Keep the field untextured and shadowless.';

export function stagePage(
  page,
  beats,
  firstPageId,
  priorCast,
  environment,
  backdrop,
  scenery
) {
  const dir = 'art/' + page.id + '/';
  const location =
    environment ||
    'Use the setting implied by this opening shot to choose scenery materials and distant terrain: ' +
      beats[0].draw;
  const job = (name, role, instruction, ratio, reference) => ({
    file: dir + name + '.png',
    role,
    ratio,
    reference,
    prompt:
      paperStyle +
      '\n' +
      (!storyPiece(role) && role !== 'studio' ? location + '\n' : '') +
      instruction
  });
  const assets = [
    job(
      'setting',
      backdrop === 'panel' ? 'panel' : 'backdrop',
      backdrop === 'panel'
        ? 'A panoramic rectangular theatre backcloth, printed edge to edge with sky and distant scenery. Opaque pigment in every corner, straight-on elevation, no figures, type or foreground props.'
        : 'One low, distant panorama for a folded paper skyline. Fill the entire width and bottom edge with continuous scenery. Reserve the plain key colour above its irregular upper contour. View straight on. Empty scenery only, behind the separately mounted cast. Leave out people, creatures, story props, lettering and the book itself.',
      '16:9'
    ),
    job(
      'ground',
      'floor',
      'An overhead printed ground texture matching this scene, filling the rectangular image corner to corner so it can be printed across an entire spread. Even light and small-scale ground details throughout. Show only the surface material and printed texture. Exclude isolated objects, typography, text, figures, perspective and page folds.',
      '16:9'
    )
  ];
  const events = {},
    layers = [],
    shots = [],
    visualBeats = [];
  let poseReference = priorCast;
  for (const [i, beat] of beats.entries()) {
    const id = 'beat' + (i + 1);
    const asset = job(
      id,
      beat.view === 'detail' ? 'insert' : 'pose',
      'Draw only this story moment: ' +
        beat.at +
        '\n' +
        beat.draw +
        '\nA single new die-cut illustration for this shot. Depict only what the line and drawing direction establish. Keep all interacting bodies, limbs, wings and held props complete inside the canvas. The camera crops the shot. Keep recognizable characters, costume, props and screen direction consistent. Clear space around the silhouette, generous margins, stable mounting edge, no lettering or printed panel border.',
      '1:1',
      poseReference
    );
    // Detail inserts can omit the cast; use the most recent character drawing
    // as the reference for the next pose rather than a disembodied hand/prop.
    if (beat.view !== 'detail') poseReference = asset.file;
    assets.push(asset);
    events[id] = 0;
    const previous = layers.at(-1);
    if (previous) previous.hide = id;
    layers.push({
      id,
      file: asset.file,
      height: 2.05,
      x: 0.15,
      z: 0.45,
      show: id
    });
    const layer = layers.at(-1);
    for (const [n, phase] of (beat.phases ?? []).entries()) {
      const variant = job(
        id + '-pose' + (n + 2),
        'pose',
        beat.at +
          '\n' +
          phase.draw +
          '\nEdit the reference as a single complete pose. Register the canvas, stationary scenery, supports, costume, scale and camera to the reference. Draw the changed grip, foot placement and weight exactly as directed. The new pose must read against a fixed reference point. Keep all interacting subjects and their contact points in frame.',
        '1:1',
        asset.file
      );
      assets.push(variant);
      (layer.poses ??= []).push({ within: phase.at, file: variant.file });
    }
    shots.push({
      event: id,
      subject: id,
      ...views[beat.view],
      ...(beat.move ? { move: beat.move } : {})
    });
    visualBeats.push({
      event: id,
      at: beat.at,
      draw: beat.draw,
      view: beat.view,
      ...(beat.move ? { move: beat.move } : {}),
      ...(layer.poses ? { phases: layer.poses } : {}),
      file: asset.file,
      ...(beat.hold ? { hold: true } : {})
    });
  }

  // Give new spreads an intermediate fold between the rear skyline and the
  // cast. An explicit empty list is a deliberate bare page.
  const scenicPieces = scenery ?? [
    {
      draw:
        'Choose one recognizable middle-distance landmark from this location: ' +
        location +
        '. Illustrate its full cut silhouette and planted base. Keep the area around it open.',
      x: -2.65,
      z: -1.3,
      height: 1.35
    }
  ];
  for (const [i, piece] of scenicPieces.entries()) {
    const id = 'scenery' + (i + 1);
    const print = job(
      id,
      'scenery',
      piece.draw +
        '\nIllustrate this single freestanding die-cut scenic structure with a clear mounting edge. Keep the silhouette complete. All cast and handled props belong to the separate pose drawings.',
      '1:1'
    );
    assets.push(print);
    layers.push({
      id,
      role: 'scenery',
      file: print.file,
      height: piece.height,
      x: piece.x,
      z: piece.z
    });
  }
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
      'Design an opaque, full-bleed chapter endpaper to print on the reverse of the turning leaf. Feature a recurring environmental motif in engraved linework, with restrained border details. A single flat print seen straight on, without lettering, perspective, cast or book mockup.',
      '1:1'
    );
    assets.push(verso);
    set.verso = verso.file;
  }
  return {
    ...page,
    events,
    layers,
    set,
    shots,
    visualBeats,
    artBriefs: assets
  };
}
const briefs = (book) => (book.pages ?? []).flatMap((p) => p.artBriefs ?? []);
const refIndex = (dir) => path.join(dir, '.paperbook', 'art-references.json');
export async function artNext(dir, book, allReady = false) {
  const index = refIndex(dir),
    ids = (await exists(index)) ? await readJSON(index) : {};
  const assets = briefs(book),
    registered = new Set(assets.map((a) => a.file));
  const jobs = [],
    waiting = [];
  const visualBeats = new Map(
    book.pages.flatMap((p) => p.visualBeats ?? []).map((b) => [b.file, b])
  );
  for (const asset of assets) {
    if (await exists(inside(dir, asset.file))) continue;
    if (
      allReady &&
      registered.has(asset.reference) &&
      !(await exists(inside(dir, asset.reference)))
    ) {
      waiting.push({ file: asset.file, reference: asset.reference });
      continue;
    }
    const prompt = inside(dir, '.paperbook/prompts/' + asset.file + '.txt');
    const plate = [
      'floor',
      'backdrop',
      'panel',
      'studio',
      'verso',
      'scenery'
    ].includes(asset.role);
    const basePrompt = asset.prompt.replace(
      legacyPagePrompt,
      paperStyle + '\n'
    );
    const direction = plate
      ? '\nThis is a separate scenic print. Keep all characters and lettering off the print.'
      : '';
    await atomic(
      prompt,
      basePrompt +
        direction +
        (cutoutRole(asset.role)
          ? '\n' +
            (asset.role === 'backdrop' ? skylineBacking : backingDirection)
          : '')
    );
    const references = plate ? book.sceneryReferences : book.artReferences;
    const refs = [
      ...new Set([...(references ?? []), ids[asset.reference]].filter(Boolean))
    ];
    const beat = visualBeats.get(asset.file);
    const job = {
      asset: asset.file,
      role: asset.role,
      reference: asset.reference,
      ...(beat ? { beat } : {}),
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
      next: 'Compare the action and identity with the reference, then register the local image with art-import. Judge the paper edge on a rendered frame at the intended shot size. Use that frame and timecode to verify a repair.'
    };
    if (!allReady) return job;
    jobs.push(job);
  }
  if (jobs.length) return { stage: 'ready', jobs, waiting };
  if (waiting.length)
    throw Object.assign(
      Error('Resolve missing or circular illustration references'),
      { code: 'ART_REFERENCE', location: waiting }
    );
  return { stage: 'complete', assets: assets.length };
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
  let matte;
  if (cutoutRole(spec.role)) {
    const sample = await run('ffmpeg', [
      '-v',
      'error',
      '-i',
      source,
      '-vf',
      'scale=96:96:flags=neighbor',
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgba',
      '-f',
      'rawvideo',
      '-'
    ]);
    matte = cutoutMatte(sample, 96, 96, spec.role === 'backdrop');
    if (!matte)
      throw Object.assign(
        Error(
          'Supply a transparent cutout or a cutout on the uniform magenta backing requested by art-next' +
            (spec.role === 'backdrop'
              ? '. For an intentionally full-bleed rectangular backdrop, set its art brief role to panel.'
              : '')
        ),
        {
          code: 'ART_MATTE',
          location: file
        }
      );
  }
  await fs.mkdir(path.dirname(dest), { recursive: true });
  const tmp = dest + '.' + randomUUID() + '.png';
  const raw = tmp + '.rgba.part';
  try {
    let input = ['-i', source];
    if (matte && matte.mode !== 'alpha') {
      const pam = await run('ffmpeg', [
        '-v',
        'error',
        '-i',
        source,
        '-frames:v',
        '1',
        '-pix_fmt',
        'rgba',
        '-f',
        'image2pipe',
        '-c:v',
        'pam',
        '-'
      ]);
      // Read decoded dimensions: autorotation can swap a JPEG's stored width and height.
      const headerEnd = pam.indexOf('ENDHDR\n');
      const header = pam.toString('ascii', 0, headerEnd);
      const width = Number(header.match(/^WIDTH (\d+)$/m)?.[1]);
      const height = Number(header.match(/^HEIGHT (\d+)$/m)?.[1]);
      const pixels = pam.subarray(headerEnd + 7);
      if (headerEnd < 0 || pixels.length !== width * height * 4)
        throw Error('Unexpected cutout dimensions');
      await fs.writeFile(raw, removeBacking(pixels, matte, width));
      input = [
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-video_size',
        width + 'x' + height,
        '-i',
        raw
      ];
    }
    await run('ffmpeg', [
      '-v',
      'error',
      ...input,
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
    await fs.rm(raw, { force: true });
  }
  return { asset: file, ...(matte ? { matte: matte.mode } : {}) };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { artImport } from '../src/art.mjs';
import { run } from '../src/io.mjs';

test('register an opaque generated JPEG with a keyed hole and a white subject on the original canvas', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'paperbook-matte-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = 'art/print.png',
    source = path.join(dir, 'native.jpg');
  const book = { pages: [{ artBriefs: [{ file, role: 'pose' }] }] };
  await run('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0xBB2975:s=192x160,drawbox=x=24:y=16:w=144:h=128:color=white:t=fill,drawbox=x=62:y=52:w=42:h=30:color=0xBB2975:t=fill',
    '-frames:v',
    '1',
    '-q:v',
    '2',
    source
  ]);
  const { stagePage, artNext } = await import('../src/art.mjs');
  const stage = stagePage(
    { id: 'p1' },
    [{ at: 'Sunrise', view: 'wide', draw: 'A calm bay.' }],
    'p1',
    undefined,
    'A calm bay at dawn.',
    'panel'
  );
  const panelBook = { pages: [stage], artReferences: ['cast'] };
  const plate = await artNext(dir, panelBook);
  assert.equal(plate.role, 'panel');
  assert.equal(plate.call.arguments.reference_images, undefined);
  assert.doesNotMatch(
    await fs.readFile(plate.call.arguments.prompt_file, 'utf8'),
    /magenta/i
  );
  const imported = await artImport(dir, panelBook, plate.asset, source);
  assert.equal(imported.matte, undefined);
  const result = await artImport(dir, book, file, source);
  assert.equal(result.matte, 'magenta');
  const raw = await run('ffmpeg', [
    '-v',
    'error',
    '-i',
    path.join(dir, file),
    '-pix_fmt',
    'rgba',
    '-f',
    'rawvideo',
    '-'
  ]);
  assert.equal(raw.length, 192 * 160 * 4);
  const alpha = (x, y) => raw[(y * 192 + x) * 4 + 3];
  assert.equal(alpha(1, 1), 0);
  assert.equal(alpha(80, 65), 0);
  assert.equal(alpha(35, 90), 255);
});

test('ready art produces real prompt files only for jobs whose reference is available', async (t) => {
  const { artNext } = await import('../src/art.mjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'paperbook-ready-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const master = 'art/p1/first.png',
    result = 'art/p1/changed.png',
    floor = 'art/p1/floor.png';
  const book = {
    pages: [
      {
        artBriefs: [
          { file: master, role: 'pose', ratio: '1:1', prompt: 'First' },
          {
            file: result,
            reference: master,
            role: 'pose',
            ratio: '1:1',
            prompt: 'Changed'
          },
          { file: floor, role: 'floor', ratio: '16:9', prompt: 'Ground' }
        ]
      }
    ]
  };
  book.artReferences = ['cast-sheet'];
  book.sceneryReferences = ['empty-set'];
  const batch = await artNext(dir, book, true);
  assert.deepEqual(batch.jobs[0].call.arguments.reference_images, [
    'cast-sheet'
  ]);
  assert.deepEqual(batch.jobs[1].call.arguments.reference_images, [
    'empty-set'
  ]);
  assert.deepEqual(
    batch.jobs.map((j) => j.asset),
    [master, floor]
  );
  const paths = batch.jobs.map((j) => j.call.arguments.prompt_file);
  assert.match(await fs.readFile(paths[0], 'utf8'), /magenta/);
  assert.match(await fs.readFile(paths[1], 'utf8'), /^Ground\n/);
  await fs.mkdir(path.dirname(path.join(dir, master)), { recursive: true });
  await fs.writeFile(path.join(dir, master), 'registered');
  assert.equal((await artNext(dir, book, true)).jobs[0].asset, result);
});

test('green key removes contaminated edges and respects interior paint; printed checkerboards stay opaque', async () => {
  const { cutoutMatte, removeBacking } = await import('../src/matte.mjs');
  const size = 32;
  const raster = (paint) => {
    const data = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        data.set([...paint(x, y), 255], (y * size + x) * 4);
    return data;
  };
  const px = (array, x, y) => [
    ...array.subarray((y * size + x) * 4, (y * size + x + 1) * 4)
  ];
  const image = raster((x, y) => {
    if (x < 5 || y < 5 || x > 26 || y > 26) return [4, 250, 5];
    if (x === 5) return [70, 136, 54];
    return [52, 130, 61];
  });
  const matte = cutoutMatte(image, size, size);
  assert.equal(matte.mode, 'green');
  removeBacking(image, matte, size);
  assert.equal(px(image, 0, 0)[3], 0);
  const [r, g, b] = px(image, 5, 16);
  assert.ok(g <= Math.max(r, b) + 4);
  assert.deepEqual(px(image, 16, 16), [52, 130, 61, 255]);
  const panorama = raster((x, y) => (y < 4 ? [255, 0, 255] : [110, 91, 52]));
  assert.equal(cutoutMatte(panorama, size, size), null);
  assert.equal(cutoutMatte(panorama, size, size, true).mode, 'magenta');
  const checker = raster((x, y) =>
    ((x >> 2) + (y >> 2)) % 2 ? [224, 224, 224] : [255, 255, 255]
  );
  assert.equal(cutoutMatte(checker, size, size), null);
});

test('wide cast shadows on the keyed backing disappear while enclosed artwork retains its pigment', async () => {
  const { cutoutMatte, removeBacking } = await import('../src/matte.mjs');
  const width = 60,
    data = Buffer.alloc(width * width * 4);
  const set = (x, y, color) => data.set(color, (y * width + x) * 4);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      let c = [241, 14, 209, 255];
      if (x >= 8 && x <= 50 && y >= 17 && y <= 44) c = [201, 147, 76, 255];
      if (x >= 10 && x < 48 && y >= 45 && y < 56) c = [99, 1, 74, 255];
      if (x >= 23 && x < 35 && y >= 27 && y < 36) c = [99, 1, 74, 255];
      set(x, y, c);
    }
  const m = cutoutMatte(data, width, width);
  assert.equal(m.mode, 'magenta');
  removeBacking(data, m, width);
  const at = (x, y) => [
    ...data.subarray((y * width + x) * 4, (y * width + x + 1) * 4)
  ];
  assert.equal(at(27, 50)[3], 0);
  assert.deepEqual(at(27, 31), [99, 1, 74, 255]);
  assert.deepEqual(at(26, 42), [201, 147, 76, 255]);
});

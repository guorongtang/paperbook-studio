import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createBook } from '../src/author.mjs';
import { compile } from '../src/timeline.mjs';
import { artNext } from '../src/art.mjs';
import { atlasTurn, atlasSceneryRise } from '../stage/turn.js';
import { shotOffset, validMove } from '../stage/shot.js';
import { renderSession } from '../src/browser.mjs';
import { run } from '../src/io.mjs';

test('a pan keeps its eye fixed and a track carries both eye and aim', () => {
  for (const kind of ['pan', 'track']) {
    const move = { kind, to: { y: 0.8 }, start: 0.2, end: 0.8 };
    assert.ok(validMove(move));
    assert.equal(shotOffset(move, 0.1).y, 0);
    assert.equal(shotOffset(move, 0.9).y, 0.8);
    assert.equal(shotOffset(move, 0.9).eyeY, kind === 'pan' ? 0 : 0.8);
  }
  assert.equal(validMove({ kind: 'push', to: { scale: 0 } }), false);
  assert.equal(validMove({ kind: 'pan', start: 0.8, end: 0.5 }), false);
});

test('fold cast then scenery, turn, open scenery then raise the new cast', () => {
  const page = { spreadIndex: 0, spreadCount: 2, body: 100, turn: 64 };
  for (let i = 0; i < 164; i++) {
    const pose = atlasTurn(page, i);
    if (pose.sweep > 0) assert.equal(pose.set + pose.cast, 0);
    if (i > 100 && pose.set < 1) assert.equal(pose.cast, 0);
    if (i < 26 && pose.cast > 0) assert.equal(pose.set, 1);
  }
  assert.ok(atlasSceneryRise(0.45, -2.6) > atlasSceneryRise(0.45, 1.8));
  for (const z of [-2.6, 0, 1.8]) {
    assert.equal(atlasSceneryRise(0, z), 0);
    assert.equal(atlasSceneryRise(1, z), 1);
  }
  assert.equal(atlasTurn(page, 163).sweep, 1);
  assert.equal(atlasTurn({ ...page, spreadIndex: 1 }, 163).sweep, 0);
});

test('authored phases get real registered art and timed frames inside the recorded shot', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-poses-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const story = path.join(dir, 'story.txt'),
    board = path.join(dir, 'board.json'),
    out = path.join(dir, 'book');
  await fs.writeFile(story, 'Climb the ladder. Look down.\n\nA star shines.');
  const beats = [
    {
      at: 'Climb',
      view: 'action',
      draw: 'At the ladder foot.',
      move: { kind: 'track', to: { y: 0.2 } },
      phases: [
        { at: 0.4, draw: 'One foot on the second rung.' },
        { at: 0.75, draw: 'Weight now on the upper foot.' }
      ]
    },
    { at: 'Look', view: 'reaction', draw: 'Looks down.' }
  ];
  await fs.writeFile(
    board,
    JSON.stringify({
      pages: [
        {
          page: 'p1',
          beats,
          scenery: [{ draw: 'A ridge.', x: -1, z: -1.5, height: 1.2 }]
        },
        {
          page: 'p2',
          beats: [{ at: 'A star', view: 'wide', draw: 'The blue planet.' }]
        }
      ]
    })
  );
  await createBook(out, { story, storyboard: board, lang: 'en' });
  const file = path.join(out, 'book.json'),
    b = JSON.parse(await fs.readFile(file));
  assert.equal(b.binding, 'atlas');
  const [a] = b.pages;
  assert.equal(a.layers[0].poses.length, 2);
  assert.equal(
    a.artBriefs.find((j) => j.file === a.layers[0].poses[0].file).reference,
    a.layers[0].file
  );
  assert.equal(a.layers.at(-1).role, 'scenery');
  b.editions.en = b.pages.map((p, i) => ({
    page: p.id,
    minFrames: 120,
    cues: [],
    events: i === 0 ? { beat1: 0, beat2: 80 } : { beat1: 0 }
  }));
  for (const p of b.pages)
    for (const art of p.artBriefs) {
      const filename = path.join(out, art.file);
      await fs.mkdir(path.dirname(filename), { recursive: true });
      await fs.writeFile(filename, 'fixture');
    }
  assert.equal((await artNext(out, b, true)).stage, 'complete');
  await fs.writeFile(file, JSON.stringify(b));
  const time = await compile(out, 'en');
  assert.deepEqual(
    time.pages[0].layers[0].poses.map((p) => p.frame),
    [32, 60]
  );
  assert.equal(
    time.pages[0].nextPrint.arrival.layers[0].file,
    b.pages[1].layers[0].file
  );
});

test(
  'atlas full and guide renders agree during the sweep and at landing',
  { skip: !process.env.PAPERBOOK_RENDER_TEST },
  async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-sweep-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    await fs.writeFile(
      path.join(dir, 'print.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle fill="#ed5763" cx="100" cy="100" r="84"/></svg>'
    );
    const pages = ['old', 'next'].map((id) => ({
      id,
      title: id,
      events: { start: 0 },
      set: { label: false },
      layers: [{ id: 'figure', height: 1.6, file: 'print.svg', x: 0.3, z: 0.3 }]
    }));
    const book = {
      kind: 'book',
      version: 1,
      fps: 30,
      binding: 'atlas',
      pages,
      editions: {
        en: pages.map((p) => ({ page: p.id, minFrames: 96, cues: [] }))
      }
    };
    await fs.writeFile(path.join(dir, 'book.json'), JSON.stringify(book));
    const full = await compile(dir, 'en'),
      guide = await compile(dir, 'en', { page: 'old', frames: 150 });
    const pixels = async (time, n, name) => {
      const s = await renderSession(dir, time, 320);
      try {
        const dest = path.join(dir, name + '.png');
        await s.still(n, dest);
        return await run('ffmpeg', [
          '-v',
          'error',
          '-i',
          dest,
          '-pix_fmt',
          'rgb24',
          '-f',
          'rawvideo',
          '-'
        ]);
      } finally {
        await s.close();
      }
    };
    const difference = (a, b) =>
      a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
    const f = full.pages[0].frames;
    assert.ok(
      difference(
        await pixels(full, f - 10, 'full'),
        await pixels(guide, f - 10, 'guide')
      ) < 0.2
    );
    assert.ok(
      difference(
        await pixels(full, f - 1, 'before'),
        await pixels(full, f, 'landing')
      ) < 3
    );
  }
);

test(
  'a requested push enlarges the same registered print in the rendered shot',
  { skip: !process.env.PAPERBOOK_RENDER_TEST },
  async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-push-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    await fs.writeFile(
      path.join(dir, 'actor.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><ellipse cx="80" cy="85" rx="38" ry="66" fill="#f00000"/></svg>'
    );
    const page = {
      id: 'p',
      title: '',
      events: { approach: 40 },
      set: { label: false },
      layers: [{ id: 'star', file: 'actor.svg', height: 1.8 }],
      shots: [
        {
          subject: 'star',
          event: 'approach',
          span: 3.5,
          subjectWidth: 2,
          move: { kind: 'push', to: { scale: 0.65 } }
        }
      ]
    };
    const book = {
      kind: 'book',
      version: 1,
      fps: 30,
      binding: 'atlas',
      pages: [page],
      editions: { en: [{ page: 'p', minFrames: 110, cues: [] }] }
    };
    await fs.writeFile(path.join(dir, 'book.json'), JSON.stringify(book));
    const s = await renderSession(dir, await compile(dir, 'en'), 320);
    try {
      const area = async (f) => {
        const file = path.join(dir, f + '.png');
        await s.still(f, file);
        const pixels = await run('ffmpeg', [
          '-v',
          'error',
          '-i',
          file,
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          '-'
        ]);
        let red = 0;
        for (let i = 0; i < pixels.length; i += 3)
          if (
            pixels[i] > 80 &&
            pixels[i] > pixels[i + 1] * 1.8 &&
            pixels[i] > pixels[i + 2] * 1.8
          )
            red++;
        return red;
      };
      const first = await area(40),
        last = await area(109);
      assert.ok(
        first > 200 && last > 1.7 * first,
        'Expected the same red subject to fill more of the picture: ' +
          [first, last]
      );
      assert.equal(await area(40), first);
    } finally {
      await s.close();
    }
  }
);

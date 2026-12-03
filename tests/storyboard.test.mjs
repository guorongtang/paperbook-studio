import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createBook } from '../src/author.mjs';
import { alignedBeatFrames, planBeats, readBoard } from '../src/storyboard.mjs';
import { compile, locate } from '../src/timeline.mjs';
import { visualCoverage } from '../src/visual-coverage.mjs';
import { exportFilm } from '../src/export.mjs';
import { run, saveJSON } from '../src/io.mjs';

test('default storyboard covers story changes and keeps a quiet moment intact', () => {
  const line =
    '木梯第三格断了。小王子抱住梯脚，用肩顶住断口。点灯人划亮火柴，灯亮了。他低下头，把火柴盒递给小王子。';
  const beats = planBeats('p1', line, 'zh');
  assert.deepEqual(
    beats.map((b) => b.view),
    ['detail', 'action', 'action', 'detail', 'detail', 'reaction', 'action']
  );
  assert.equal(beats.map((b) => b.at).join(''), line);
  assert.equal(planBeats('p1', '雪地里只有一盏灯。', 'zh').length, 1);
  assert.equal(planBeats('p1', 'The king opens the map.', 'en').length, 2);
  for (const text of [
    'At noon,   he listens. Then he smiles.',
    'The counter reads 1,200. Then it stops.'
  ]) {
    const result = planBeats('p1', text, 'en');
    assert.ok(result.every((b) => text.includes(b.at)));
    assert.ok(result.length >= 2);
  }
});

test('authored visual beats require ordered literal quotes on the correct page', () => {
  const story = '灯灭了。他接住灯。';
  const beats = [
    { at: '灯灭', view: 'detail', draw: '灯芯留下一缕烟。' },
    { at: '他接住', view: 'action', draw: '两手托着灯底。', hold: true }
  ];
  assert.deepEqual(
    readBoard({ pages: [{ page: 'p1', beats }] }, [{ page: 'p1' }]),
    [{ page: 'p1', beats }]
  );
  assert.equal(planBeats('p1', story, 'zh', beats)[1].hold, true);
  const invalid = { code: 'STORYBOARD_SPEC' };
  assert.throws(() => readBoard({ pages: [] }, [{ page: 'p1' }]), invalid);
  assert.throws(
    () => planBeats('p1', story, 'zh', beats.toReversed()),
    invalid
  );
  assert.throws(
    () =>
      planBeats('p1', story, 'zh', [beats[0], { ...beats[1], at: '没写过' }]),
    invalid
  );
});

async function bookFixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'paperbook-storybeats-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const story = path.join(dir, 'story.txt'),
    out = path.join(dir, 'book');
  await fs.writeFile(story, 'Quiet. Snap! Safe.');
  const beats = ['Quiet', 'Snap', 'Safe'].map((at, i) => ({
    at,
    view: 'action',
    draw: ['The ladder stands.', 'A rung breaks.', 'Hands catch the ladder.'][i]
  }));
  const board = path.join(dir, 'board.json');
  await saveJSON(board, { pages: [{ page: 'p1', scenery: [], beats }] });
  await createBook(out, { story, lang: 'en', storyboard: board });
  const file = path.join(out, 'book.json'),
    spec = JSON.parse(await fs.readFile(file));
  const page = spec.pages[0],
    score = spec.editions.en[0],
    cue = score.cues[0];
  // Use identical framing and a distinct print colour for each drawing. Only
  // the drawing can account for a colour change in the exported shot.
  delete page.set;
  for (const [i, layer] of page.layers.entries()) {
    const dest = path.join(out, layer.file);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await run('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=' + ['red', 'lime', 'blue'][i] + ':s=160x160',
      '-frames:v',
      '1',
      dest
    ]);
  }
  await fs.mkdir(path.join(out, 'audio'));
  await run('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=duration=4:frequency=330',
    '-ar',
    '48000',
    path.join(out, cue.file)
  ]);
  cue.frame = 0;
  cue.trimFrames = 0;
  cue.alignment = 'words.json';
  await saveJSON(path.join(out, cue.alignment), {
    words: [
      { word: 'Quiet', start: 0, end: 0.8 },
      { word: 'Snap', start: 2, end: 2.5 },
      { word: 'Safe', start: 3, end: 3.8 }
    ]
  });
  score.cues.push({
    id: 'crack',
    file: cue.file,
    kind: 'foley',
    event: 'beat2',
    maxFrames: 3
  });
  await saveJSON(file, spec);
  return { out, spec, file };
}

test('recorded cuts and Foley share word onsets, timing overrides and duration fallback', async (t) => {
  const { out, spec, file } = await bookFixture(t);
  const check = async (expected) => {
    const tl = await compile(out, 'en'),
      p = tl.pages[0];
    assert.equal(p.events.beat2, expected);
    assert.equal(p.cues.find((c) => c.id === 'crack').at, expected);
    assert.equal(locate(tl, expected - 1).visualBeat.event, 'beat1');
    assert.equal(locate(tl, expected).visualBeat.event, 'beat2');
    return p;
  };
  const measured = await check(60);
  const guide = await compile(out, 'en', { page: 'p1' });
  assert.equal(guide.frames, measured.frames);
  assert.deepEqual(guide.pages[0].events, measured.events);
  assert.equal(measured.events.beat3, 90);
  const alignment = path.join(out, spec.editions.en[0].cues[0].alignment);
  const words = JSON.parse(await fs.readFile(alignment)).words;
  await saveJSON(alignment, { segments: [{ words }] });
  await check(60);
  const score = spec.editions.en[0];
  score.events = { beat2: 45 };
  await saveJSON(file, spec);
  await check(45);
  delete score.events;
  delete score.cues[0].alignment;
  await saveJSON(file, spec);
  await check(40);
  const ids = new Map(measured.layers.map((l) => [l.file, 'same-pixels']));
  const held = visualCoverage({ ...measured, body: 300 }, 0, 300, ids);
  assert.equal(held.drawingChanges, 0);
  assert.equal(held.longHolds[0].endFrame, 300);
  assert.equal(held.longHolds[0].intentional, false);
});

test(
  'rendered MP4 shows all three separate prints at their narration cuts',
  { skip: !process.env.PAPERBOOK_RENDER_TEST },
  async (t) => {
    const { out } = await bookFixture(t);
    const file = path.join(out, 'film.mp4');
    await exportFilm(out, 'en', { width: 640, out: file, deep: true });
    for (const [i, n] of [59, 60, 90].entries()) {
      const pixels = await run('ffmpeg', [
        '-v',
        'error',
        '-i',
        file,
        '-vf',
        'select=eq(n\\,' + n + '),crop=24:24:(iw-24)/2:(ih-24)/2,scale=1:1',
        '-frames:v',
        '1',
        '-pix_fmt',
        'rgb24',
        '-f',
        'rawvideo',
        '-'
      ]);
      assert.equal(pixels.length, 3);
      assert.ok(
        pixels[i] >
          Math.max(...[0, 1, 2].filter((j) => j !== i).map((j) => pixels[j])) +
            40,
        String([...pixels])
      );
    }
  }
);

test('real ASR homophones outside a unique spoken cue do not shift its cut back to an estimate', () => {
  const text = '他抱着纸鸟绕着星球跑起来，披风鼓成了帆。叮的一声，铃铛响了。';
  const recorded =
    '他抱着纸鸟绕着星球跑起来，披风鼓成了翻。叮的一声，鱗当响了。';
  const words = Array.from(recorded, (word, i) => ({
    word,
    start: i / 3,
    end: (i + 1) / 3
  }));
  const beats = [
    { at: '叮的一声', event: 'ring' },
    { at: '铃铛响了', event: 'miss' }
  ];
  const cue = { text, at: 8, trim: 2 };
  assert.deepEqual(alignedBeatFrames(beats, cue, words), {
    ring: 6 + recorded.indexOf('叮') * 10
  });
  assert.deepEqual(
    alignedBeatFrames(
      beats,
      {
        ...cue,
        text: '山那边传来了叮的一声，从此村里的人再也没有见到那列火车。'
      },
      words
    ),
    {}
  );
});

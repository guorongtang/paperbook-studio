import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { frameOf, locked, inside, run, saveJSON } from '../src/io.mjs';
import { compile, locate } from '../src/timeline.mjs';
import { createBook } from '../src/author.mjs';
import { exportFilm } from '../src/export.mjs';

async function scratch(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'paperbook-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
test('clock at 30 fps and project-relative asset paths', () => {
  assert.equal(frameOf('02:43'), 4890);
  assert.equal(frameOf('4:44.24'), 8527);
  assert.throws(() => frameOf('1:70'));
  assert.throws(() => inside('/project', '../escape'));
});
test('new projects do not overwrite existing projects', async (t) => {
  const dir = await scratch(t),
    txt = path.join(dir, 'story.txt'),
    out = path.join(dir, 'book');
  await fs.writeFile(
    txt,
    '# Arrival\nA boat arrives.\n\n# Letter\nA letter answers.'
  );
  await createBook(out, { story: txt, lang: 'en' });
  const b = JSON.parse(await fs.readFile(path.join(out, 'book.json')));
  assert.equal(b.pages.length, 2);
  assert.equal(b.ratio, '16:9');
  assert.equal(b.editions.en[1].cues[0].text, 'A letter answers.');
  await assert.rejects(
    () => createBook(out, { story: txt, lang: 'en' }),
    /already exists/
  );
});
test('a concurrent operation cannot remove the current owner lock', async (t) => {
  const file = path.join(await scratch(t), 'active.lock');
  await locked(file, async () => {
    await assert.rejects(() => locked(file, () => {}), /active operation/);
    assert.equal(Number(await fs.readFile(file)), process.pid);
  });
});
async function fixture(t) {
  const d = await scratch(t);
  await run('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=0.5',
    '-ar',
    '48000',
    path.join(d, 'tone.wav')
  ]);
  await saveJSON(path.join(d, 'words.json'), {
    words: [{ word: 'send', start: 0.2, end: 0.4 }]
  });
  await saveJSON(path.join(d, 'book.json'), {
    version: 1,
    kind: 'book',
    fps: 30,
    title: 'Test',
    pages: [{ id: 'turn', title: 'Post', events: { touch: 2 }, layers: [] }],
    editions: {
      en: [
        {
          page: 'turn',
          minFrames: 45,
          anchors: { touch: { cue: 'speech', index: 0 } },
          cues: [
            { id: 'contact', kind: 'foley', file: 'tone.wav', event: 'touch' },
            {
              id: 'speech',
              kind: 'voice',
              frame: 4,
              text: 'Send',
              file: 'tone.wav',
              alignment: 'words.json'
            }
          ]
        }
      ]
    }
  });
  return d;
}
test('word-bound Foley follows the actual take even when listed first', async (t) => {
  const d = await fixture(t),
    tl = await compile(d, 'en'),
    page = tl.pages[0];
  assert.equal(page.events.touch, 10);
  assert.equal(page.cues.find((c) => c.id === 'contact').at, 10);
  assert.deepEqual(locate(tl, 10).active, ['speech', 'contact']);
  assert.throws(() => locate(tl, tl.frames));
});
test(
  'one-second partial export has exactly thirty frame durations, stereo audio and subtitles',
  { skip: !process.env.PAPERBOOK_RENDER_TEST },
  async (t) => {
    const d = await fixture(t);
    const film = await exportFilm(d, 'en', {
      first: 0,
      end: 30,
      width: 640,
      deep: true
    });
    assert.equal(film.frames, 30);
    assert.equal(film.duration, 1);
    assert.equal(film.channels, 2);
    assert.ok(film.subtitles);
  }
);

test('desktop recording can use the saved ListenHub OpenAPI key without a shell variable', async (t) => {
  const { seedCredential } = await import('../src/seed.mjs');
  const home = await scratch(t);
  await saveJSON(path.join(home, '.config', 'listenhub', 'openapi.json'), {
    apiKey: 'test-config-key'
  });
  assert.equal((await seedCredential({}, home)).key, 'test-config-key');
  assert.deepEqual(
    await seedCredential({ LISTENHUB_API_KEY: 'test-override' }, home),
    { source: 'environment', key: 'test-override' }
  );
});

test('sample boundaries share endpoints at fractional samples per frame', async () => {
  const { sampleAt } = await import('../src/timeline.mjs');
  for (const [fps, hz] of [
    [30, 48000],
    [24, 44100],
    [30, 44100]
  ]) {
    let total = 0;
    for (let f = 0; f < fps * 300; f++)
      total += sampleAt(f + 1, fps, hz) - sampleAt(f, fps, hz);
    assert.equal(total, hz * 300);
  }
});

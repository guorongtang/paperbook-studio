import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createBook } from '../src/author.mjs';
import { compile, locate } from '../src/timeline.mjs';
import { renderSession } from '../src/browser.mjs';
import { turnPose, spreadAngle } from '../stage/turn.js';
import { leafAngles } from '../stage/binding.js';

test('fold the complete cast and set before sweeping, transfer the stack, hold the last page', () => {
  const page = { spreadIndex: 0, spreadCount: 2, body: 80, turn: 54 };
  const final = { ...page, spreadIndex: 1 };
  for (let f = 0; f < 134; f++) {
    const pose = turnPose(page, f),
      angles = leafAngles(0, 2, pose.sweep);
    if (pose.sweep > 0) {
      assert.equal(pose.set, 0);
      assert.equal(pose.cast, 0);
    }
    assert.equal(angles.uncovered, angles.stack);
    if (f > 80) assert.ok(pose.cast <= pose.set);
    assert.equal(turnPose(final, f).sweep, 0);
  }
  assert.equal(turnPose(page, 80).cast, 1);
  const end = turnPose(page, 133),
    start = turnPose(final, 0);
  assert.equal(end.sweep, 1);
  assert.equal(end.pull, start.pull);
  assert.equal(end.landing, start.landing);
  assert.equal(turnPose(final, 133).cast, 1);
  assert.ok(
    Math.abs(leafAngles(0, 2, 1).right - Math.PI - spreadAngle(1, 2)) < 1e-9
  );
});

test('the scene template shares its studio and requests a chapter print on subsequent pages', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'binding-author-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const story = path.join(dir, 'story.txt'),
    out = path.join(dir, 'book');
  await fs.writeFile(story, 'A star rises.\n\nThe sun returns.');
  await createBook(out, { story, layout: 'staged', ratio: '9:16' });
  const spec = JSON.parse(await fs.readFile(path.join(out, 'book.json')));
  assert.equal(spec.ratio, '9:16');
  const [a, b] = spec.pages;
  assert.equal(a.set.studio, b.set.studio);
  assert.equal(b.artBriefs.find((x) => x.role === 'verso').file, b.set.verso);
  await assert.rejects(
    createBook(path.join(dir, 'invalid'), { story, ratio: '1:1' }),
    /ratio/
  );
});

test(
  'a single-page guide renders the same turn and landing as the full book when seeking',
  { skip: !process.env.PAPERBOOK_RENDER_TEST },
  async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'binding-stage-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const pages = ['one', 'two', 'three'].map((id) => ({
      id,
      title: id,
      layers: [],
      palette: 'ivory'
    }));
    const editions = {
      en: pages.map((p) => ({ page: p.id, minFrames: 66, cues: [] }))
    };
    await fs.writeFile(
      path.join(dir, 'book.json'),
      JSON.stringify({ kind: 'book', version: 1, fps: 30, pages, editions })
    );
    const full = await compile(dir, 'en'),
      guide = await compile(dir, 'en', { page: 'two', frames: 120 });
    const p = full.pages[1];
    assert.equal(full.ratio, '16:9');
    assert.equal(full.pages[2].turn, 0);
    assert.equal(locate(full, full.frames - 1).turning, false);
    assert.deepEqual({ ...p, start: 0 }, guide.pages[0]);
    for (const [tl, name, offset] of [
      [full, 'full', p.start],
      [guide, 'guide', 0]
    ]) {
      const scene = await renderSession(dir, tl, 320, '4:5');
      try {
        for (const f of [109, 119, 0, 109, 47])
          await scene.still(offset + f, path.join(dir, name + f + '.png'));
        assert.deepEqual(await scene.auditFrames(offset, offset + 120), []);
      } finally {
        await scene.close();
      }
    }
    for (const f of [109, 119, 0, 47])
      assert.deepEqual(
        await fs.readFile(path.join(dir, 'full' + f + '.png')),
        await fs.readFile(path.join(dir, 'guide' + f + '.png'))
      );
  }
);

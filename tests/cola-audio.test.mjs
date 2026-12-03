import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  audioNext,
  audioDispatch,
  audioResult,
  nativeJobs
} from '../src/cola-audio.mjs';
import { createBook } from '../src/author.mjs';
import { compile } from '../src/timeline.mjs';
import { fileHash, probe, run, saveJSON } from '../src/io.mjs';

async function project(t, cues) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cola-paperbook-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const book = {
    version: 1,
    kind: 'book',
    fps: 30,
    title: 'Stage',
    pages: [{ id: 'door', layers: [], events: { tap: 8 } }],
    editions: { zh: [{ page: 'door', cues }] }
  };
  await saveJSON(path.join(dir, 'book.json'), book);
  return { dir, book };
}
const speech = {
  id: 'king',
  kind: 'voice',
  text: '慢一点。',
  file: 'takes/king.wav',
  colaAudio: {
    mode: 'create',
    text: '国王忍住笑意，轻声说：“慢一点。”',
    duration_hint: 5,
    voice_ids: ['user-selected']
  }
};
const shown = (body, details) =>
  JSON.stringify({
    content: [
      {
        type: 'text',
        text: typeof body === 'string' ? body : JSON.stringify(body)
      }
    ],
    details
  });
async function submit(dir, book) {
  const quote = await audioNext(dir, book, 'zh'),
    job = quote.job;
  await audioResult(
    dir,
    book,
    'zh',
    job,
    shown({ estimatedCredits: 24, assumedDurationSeconds: 5 })
  );
  const create = await audioDispatch(dir, book, 'zh', job, {});
  assert.equal(
    quote.call.arguments.duration_hint,
    create.call.arguments.duration_hint
  );
  return { job, create: create.call.arguments };
}
async function tone(file, hz = 440) {
  await run('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=' + hz + ':duration=0.35',
    '-ar',
    '44100',
    file
  ]);
}
test('Cola quote, interrupted dispatch, retryable output, text-only delivery and restoration', async (t) => {
  const { dir, book } = await project(t, [speech]);
  const { job, create } = await submit(dir, book);
  assert.deepEqual(create.voice_ids, ['user-selected']);
  assert.equal(create.format, 'wav');
  assert.equal(create.action, 'create_audio');
  assert.equal((await audioNext(dir, book, 'zh')).stage, 'dispatched');
  await assert.rejects(audioDispatch(dir, book, 'zh', job, {}), {
    code: 'AUDIO_DISPATCH_STATE'
  });
  await assert.rejects(compile(dir, 'zh'), { code: 'AUDIO_NOT_READY' });
  await audioResult(dir, book, 'zh', job, '', 'existing-id');
  const pending = await audioNext(dir, book, 'zh');
  assert.equal(pending.call.arguments.task_id, 'existing-id');
  assert.equal(pending.call.arguments.action, 'get_audio');
  const failed = shown(
    '[ERROR] Audio generation failed. task_id: existing-id\n\n' +
      JSON.stringify({
        data: { id: 'existing-id', status: 'failed', retryableOutput: true }
      }),
    { listenhubVoice: { taskId: 'existing-id', taskStatus: 'failed' } }
  );
  assert.equal(
    (await audioResult(dir, book, 'zh', job, failed)).call.arguments.action,
    'retry_audio_output'
  );
  const src = path.join(dir, 'line.wav');
  await tone(src);
  const good =
    'Saved to: ' +
    src +
    '\ntask_id: existing-id\nThe files are not shown to the user yet.\n\n' +
    JSON.stringify({
      code: 0,
      data: {
        id: 'existing-id',
        status: 'success',
        model: 'listenhub-voice-1.5'
      }
    });
  await assert.rejects(
    audioResult(
      dir,
      book,
      'zh',
      job,
      good.replace('listenhub-voice-1.5', 'other')
    ),
    { code: 'AUDIO_MODEL' }
  );
  await assert.rejects(
    audioResult(
      dir,
      book,
      'zh',
      job,
      good.replaceAll('existing-id', 'another-id')
    ),
    { code: 'AUDIO_TASK_ID' }
  );
  assert.equal((await audioResult(dir, book, 'zh', job, good)).stage, 'ready');
  assert.equal((await audioNext(dir, book, 'zh')).stage, 'complete');
  assert.equal(
    (await probe(path.join(dir, speech.file))).streams[0].sample_rate,
    '48000'
  );
  await compile(dir, 'zh');
  await fs.unlink(path.join(dir, speech.file));
  assert.equal(
    (await audioNext(dir, book, 'zh')).call.arguments.action,
    'get_audio'
  );
  await audioResult(dir, book, 'zh', job, good);
  assert.equal((await audioNext(dir, book, 'zh')).stage, 'complete');
});
test('one separated task supplies named music and effects even when returned in reverse order', async (t) => {
  const spec = {
    mode: 'separate',
    text: 'Split music and effects.',
    source_audio: 'a'.repeat(32),
    duration_hint: 8
  };
  const cues = ['effects', 'music'].map((track, i) => ({
    id: track,
    kind: i ? 'music' : 'foley',
    file: 'takes/' + track + '.wav',
    colaAudio: { ...spec, track }
  }));
  const { dir, book } = await project(t, cues);
  const { job } = await submit(dir, book);
  const tracks = ['music', 'effects'];
  const paths = tracks.map((track) => path.join(dir, track + '.wav'));
  await tone(paths[0]);
  await tone(paths[1], 1200);
  const raw = shown(
    'Saved to: ' +
      paths[0] +
      '\nSaved to: ' +
      paths[1] +
      '\ntask_id: tracks\n\n' +
      JSON.stringify({
        data: {
          id: 'tracks',
          status: 'success',
          outputs: tracks.map((trackType) => ({
            type: 'audio',
            trackType,
            url: 'https://example.org/take'
          }))
        }
      }),
    {
      listenhubVoice: { taskId: 'tracks', taskStatus: 'success' },
      producedFiles: paths.map((path) => ({
        path,
        source: 'listenhub.gen_audio'
      }))
    }
  );
  const result = await audioResult(dir, book, 'zh', job, raw);
  assert.equal(result.files.length, 2);
  assert.equal((await audioNext(dir, book, 'zh')).jobs, 1);
  const compare = path.join(dir, 'expected.wav');
  await run('ffmpeg', [
    '-v',
    'error',
    '-i',
    paths[1],
    '-ar',
    '48000',
    '-c:a',
    'pcm_s16le',
    compare
  ]);
  assert.equal(
    await fileHash(compare),
    await fileHash(path.join(dir, cues[0].file))
  );
});
test('reject incompatible modes and distinguish native jobs from missing local recordings', async (t) => {
  const { dir, book } = await project(t, [structuredClone(speech)]);
  const cue = book.editions.zh[0].cues[0];
  cue.kind = 'foley';
  assert.throws(() => nativeJobs(dir, book, 'zh'), { code: 'AUDIO_SPEC' });
  cue.colaAudio = {
    mode: 'reference_video',
    video: '/local/movie.mp4',
    text: 'Footsteps only',
    duration_hint: 5
  };
  assert.throws(() => nativeJobs(dir, book, 'zh'), { code: 'AUDIO_SPEC' });
  cue.colaAudio.video = 'a'.repeat(32);
  assert.equal(
    (await audioNext(dir, book, 'zh')).call.arguments.mode,
    'reference_video'
  );
  cue.colaAudio = {
    mode: 'dubbing',
    video: 'a'.repeat(32),
    target_language: 'en',
    duration_hint: 9
  };
  assert.equal(
    (await audioNext(dir, book, 'zh')).call.arguments.mode,
    'dubbing'
  );
  cue.colaAudio.duration_hint = 361;
  assert.throws(() => nativeJobs(dir, book, 'zh'), { code: 'AUDIO_SPEC' });
});
test('native onboarding uses the requested speaker, direct recording remains available, and guides need no audio', async (t) => {
  const { dir } = await project(t, []);
  const story = path.join(dir, 'story.txt');
  await fs.writeFile(story, '慢一点。');
  const out = path.join(dir, 'new');
  await createBook(out, {
    story,
    lang: 'zh',
    audio: 'cola',
    layout: 'bare',
    voice: 'selected-voice'
  });
  const book = JSON.parse(
    await fs.readFile(path.join(out, 'book.json'), 'utf8')
  );
  assert.deepEqual(book.editions.zh[0].cues[0].colaAudio.voice_ids, [
    'selected-voice'
  ]);
  const prompt = book.editions.zh[0].cues[0].colaAudio;
  assert.ok(
    prompt.text.includes('[0.2s:' + prompt.duration_hint.toFixed(1) + 's]')
  );
  assert.ok(prompt.text.includes('"慢一点。"'));
  await fs.writeFile(story, '铃声响了。'.repeat(340));
  await assert.rejects(
    createBook(path.join(dir, 'long'), { story, audio: 'cola' }),
    {
      code: 'AUDIO_SPEC',
      location: 'p1.colaAudio.text'
    }
  );
  await assert.rejects(compile(out, 'zh', { page: 'p1' }), {
    code: 'GUIDE_DURATION'
  });
  const guide = await compile(out, 'zh', { page: 'p1', frames: 120 });
  assert.equal(guide.frames, 120);
  assert.deepEqual(guide.pages[0].cues, []);
  await assert.rejects(compile(out, 'zh'), { code: 'AUDIO_NOT_READY' });
});

test('staged story issues drawable assets and accepts a registered transparent pose', async (t) => {
  const { artNext, artImport } = await import('../src/art.mjs');
  const { dir } = await project(t, []);
  const story = path.join(dir, 'story.txt');
  await fs.writeFile(story, 'The king opens the map.');
  const out = path.join(dir, 'book');
  await createBook(out, { story, layout: 'staged', lang: 'en' });
  const book = JSON.parse(
    await fs.readFile(path.join(out, 'book.json'), 'utf8')
  );
  assert.equal(book.pages[0].layers[0].hide, 'beat2');
  assert.equal((await artNext(out, book)).call.name, 'gen_image');
  const first = 'art/p1/beat1.png',
    source = path.join(dir, 'src.png');
  await run('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=white@0:size=160x160,format=rgba,drawbox=x=30:y=20:w=100:h=130:color=red@1:t=fill:replace=1',
    '-frames:v',
    '1',
    source
  ]);
  await artImport(out, book, first, source, 'b'.repeat(32));
  await assert.rejects(artImport(out, book, first, source), /exists/);
  const opaque = path.join(dir, 'opaque.png');
  await run('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=red:size=160x160',
    '-frames:v',
    '1',
    opaque
  ]);
  await assert.rejects(
    artImport(out, book, 'art/p1/setting.png', opaque),
    /transparent/
  );
  await artImport(out, book, 'art/p1/setting.png', source);
  await artImport(out, book, 'art/p1/ground.png', opaque);
  const after = await artNext(out, book);
  assert.equal(after.asset, 'art/p1/beat2.png');
  assert.deepEqual(after.call.arguments.reference_images, ['b'.repeat(32)]);
  await artImport(out, book, after.asset, source);
  const landmark = await artNext(out, book);
  assert.equal(landmark.role, 'scenery');
  await artImport(out, book, landmark.asset, source);
  const studio = await artNext(out, book);
  assert.equal(studio.role, 'studio');
  await artImport(out, book, studio.asset, opaque);
  assert.equal((await artNext(out, book)).stage, 'complete');
});

test('a guide locks the turn and event frames while a full-page Foley stem preserves its offset', async (t) => {
  const { dir, book } = await project(t, [
    { id: 'tap', kind: 'foley', file: 'sound.wav', sync: 'picture' }
  ]);
  await run('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=780:duration=0.1',
    '-af',
    'adelay=1000:all=1',
    '-ar',
    '48000',
    path.join(dir, 'sound.wav')
  ]);
  const page = book.editions.zh[0];
  page.pictureGuide = { frames: 120, turn: 30, events: { tap: 8 } };
  await saveJSON(path.join(dir, 'book.json'), book);
  const tl = await compile(dir, 'zh');
  assert.equal(tl.frames, 120);
  assert.equal(tl.pages[0].cues[0].trim, 0);
  const take = page.cues[0];
  take.syncPoint = { event: 'tap', sourceFrame: 30 };
  await saveJSON(path.join(dir, 'book.json'), book);
  const aligned = (await compile(dir, 'zh')).pages[0].cues[0];
  assert.equal(aligned.trim, 22);
  assert.equal(aligned.at, 0);
  take.syncPoint.sourceFrame = 2;
  await saveJSON(path.join(dir, 'book.json'), book);
  const later = (await compile(dir, 'zh')).pages[0].cues[0];
  assert.equal(later.at, 6);
  assert.equal(later.trim, 0);
  take.frame = 0;
  await saveJSON(path.join(dir, 'book.json'), book);
  await assert.rejects(compile(dir, 'zh'), { code: 'FOLEY_SYNC_POINT' });
  delete take.frame;
  book.pages[0].events.tap = 9;
  await saveJSON(path.join(dir, 'book.json'), book);
  await assert.rejects(compile(dir, 'zh'), { code: 'PICTURE_TIMING_CHANGED' });
});

test('an explicit no-estimate dispatch is recorded once and can recover its task', async (t) => {
  const { dir, book } = await project(t, [speech]);
  const { job } = await audioNext(dir, book, 'zh');
  await assert.rejects(audioDispatch(dir, book, 'zh', job, {}), {
    code: 'AUDIO_DISPATCH_STATE'
  });
  const flag = { 'skip-estimate': true };
  const create = await audioDispatch(dir, book, 'zh', job, flag);
  assert.equal(create.call.arguments.action, 'create_audio');
  await assert.rejects(audioDispatch(dir, book, 'zh', job, flag), {
    code: 'AUDIO_DISPATCH_STATE'
  });
  const state = JSON.parse(
    await fs.readFile(nativeJobs(dir, book, 'zh')[0].receipt, 'utf8')
  );
  assert.equal(state.estimateSkipped, true);
  assert.equal(state.quote, undefined);
  await audioResult(dir, book, 'zh', job, '', 'cold-task-id');
  assert.equal(
    (await audioNext(dir, book, 'zh')).call.arguments.task_id,
    'cold-task-id'
  );
});

test('a failed sound-performance task retains the provider code for a corrected take', async (t) => {
  const { dir, book } = await project(t, [speech]);
  const { job } = await submit(dir, book);
  const response = JSON.stringify({
    data: {
      id: 'needs-words',
      status: 'failed',
      retryableOutput: false,
      errorCode: '33016',
      errorMessage: 'Please add the exact words to be spoken.'
    }
  });
  const state = await audioResult(dir, book, 'zh', job, response);
  assert.equal(state.stage, 'failed');
  assert.equal(state.serviceError.code, '33016');
  assert.equal(
    (await audioNext(dir, book, 'zh')).serviceError.message,
    'Please add the exact words to be spoken.'
  );
});

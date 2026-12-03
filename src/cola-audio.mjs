import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  digest,
  exists,
  fileHash,
  inside,
  readJSON,
  run,
  saveJSON
} from './io.mjs';

const model = 'listenhub-voice-1.5';
const references = [
  'video',
  'source_audio',
  'reference_image',
  'custom_subtitle'
];
const options = {
  create: ['text', 'voice_ids', 'reference_audios', 'reference_image'],
  reference_video: ['text', 'video', 'voice_ids', 'reference_audios'],
  separate: ['text', 'source_audio'],
  dubbing: [
    'video',
    'target_language',
    'glossary',
    'custom_subtitle',
    'dialogue_enhancement'
  ]
};
const dubLanguages =
  'zh en ja ko de fr pt-BR th id vi ms fil it ru nl pl tr sv es-ES es-MX ar pt-PT fi da no cs hu el ro hi'.split(
    ' '
  );
function fail(code, message, location) {
  throw Object.assign(Error(message), { code, location });
}
const toolCall = (params) => ({ name: 'gen_audio', arguments: params });
function mediaId(value) {
  if (typeof value !== 'string') return false;
  if (/^[a-f0-9]{32}$/i.test(value)) return true;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function nativeRequest(cue, where) {
  const spec = cue.colaAudio;
  const mode = spec.mode ?? 'create';
  const invalid = (message) => fail('AUDIO_SPEC', message, where);
  if (!Object.hasOwn(options, mode)) invalid('Unknown gen_audio mode');
  if (cue.seed) invalid('Choose one audio provider for this cue');
  if (!cue.file?.toLowerCase().endsWith('.wav'))
    invalid('The destination must be a project WAV');
  for (const k of Object.keys(spec)) {
    if (!['mode', 'duration_hint', 'track', ...options[mode]].includes(k))
      invalid('Unsupported field for ' + mode + ': ' + k);
  }
  const duration = spec.duration_hint;
  if (!Number.isFinite(duration) || duration <= 0 || duration > 360)
    invalid('duration_hint must be in (0, 360] seconds');
  const params = { mode, duration_hint: duration, format: 'wav' };
  if (mode !== 'dubbing') params.text = spec.text ?? cue.text;
  for (const key of options[mode]) {
    if (spec[key] !== undefined) params[key] = spec[key];
  }
  if (mode !== 'dubbing') {
    const text = params.text ?? cue.text;
    if (typeof text !== 'string' || !text.trim() || text.length > 1400)
      invalid('Supply 1–1400 characters of text for ' + mode);
    params.text = text.trim();
  }
  if (
    mode === 'create' &&
    (!['voice', 'dialogue'].includes(cue.kind) || !cue.text?.trim())
  )
    invalid(
      'Spoken create needs a line of dialogue or narration. Use reference_video for picture-synced Foley.'
    );
  if (['reference_video', 'dubbing'].includes(mode) && !params.video)
    invalid('Supply the reference video fileId or public URL');
  if (mode === 'separate' && (!params.source_audio || !spec.track))
    invalid('Stem separation needs source_audio and the output track label');
  if (
    spec.track !== undefined &&
    (typeof spec.track !== 'string' || !spec.track.trim())
  )
    invalid('track must be an output label');
  if (mode === 'dubbing' && !dubLanguages.includes(params.target_language))
    invalid('Select a dubbing language supported by gen_audio');
  if (
    params.glossary &&
    (!Array.isArray(params.glossary) ||
      params.glossary.length > 100 ||
      params.glossary.some(
        (g) => !g?.source?.trim?.() || !g?.target?.trim?.()
      ) ||
      params.custom_subtitle)
  )
    invalid(
      'Use up to 100 source/target glossary entries or a custom subtitle'
    );
  if (
    params.dialogue_enhancement &&
    !['off', 'low', 'medium', 'high'].includes(params.dialogue_enhancement)
  )
    invalid('Unknown dubbing enhancement');
  for (const field of references) {
    if (params[field] !== undefined && !mediaId(params[field]))
      invalid(field + ' needs a cloud fileId or public URL');
  }
  const voices = params.voice_ids ?? [],
    refs = params.reference_audios ?? [];
  if (
    !Array.isArray(voices) ||
    !Array.isArray(refs) ||
    voices.some((v) => typeof v !== 'string' || !v.trim()) ||
    refs.some((v) => !mediaId(v)) ||
    voices.length + refs.length > 6 ||
    (params.reference_image && voices.length + refs.length)
  )
    invalid(
      'Check voice_ids and reference_audios (up to six voices, or a reference image)'
    );
  return params;
}

export function nativeJobs(dir, book, lang) {
  const pages = book.editions?.[lang];
  if (!Array.isArray(pages))
    fail('AUDIO_EDITION', 'No editable edition for ' + lang);
  const jobs = new Map();
  const owners = new Map();
  // A target can be reused by multiple pages, but cannot represent two different takes or stems.
  for (const [language, scores] of Object.entries(book.editions)) {
    for (const page of scores)
      for (const cue of page.cues ?? []) {
        const where = { language, page: page.page, cue: cue.id };
        const target = inside(dir, cue.file);
        const params = cue.colaAudio ? nativeRequest(cue, where) : null;
        const key = params ? digest(JSON.stringify([language, params])) : null;
        const owner = key
          ? key + '/' + (cue.colaAudio.track ?? '')
          : 'external';
        if (owners.has(target) && owners.get(target) !== owner)
          fail(
            'AUDIO_TARGET_CONFLICT',
            'Two recordings use ' + cue.file,
            where
          );
        owners.set(target, owner);
        if (!params || language !== lang) continue;
        if (!jobs.has(key))
          jobs.set(key, {
            key,
            params,
            filename:
              cue.id.replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 36) +
              '-' +
              key.slice(0, 8),
            receipt: path.join(dir, '.paperbook', 'cola-audio', key + '.json'),
            cues: []
          });
        jobs
          .get(key)
          .cues.push({ ...where, file: cue.file, track: cue.colaAudio.track });
      }
  }
  return [...jobs.values()];
}
async function stateFor(job) {
  return (await exists(job.receipt))
    ? readJSON(job.receipt)
    : { stage: 'estimate' };
}
async function intact(dir, job, state) {
  for (const cue of job.cues) {
    const file = inside(dir, cue.file);
    if (
      !state.files?.[cue.file] ||
      !(await exists(file)) ||
      (await fileHash(file)) !== state.files[cue.file]
    )
      return false;
  }
  return true;
}

function instruction(job, state) {
  const base = { job: job.key, cues: job.cues, stage: state.stage };
  switch (state.stage) {
    case 'estimate':
      return {
        ...base,
        call: toolCall({
          action: 'estimate_audio_credits',
          mode: job.params.mode,
          duration_hint: job.params.duration_hint
        })
      };
    case 'quoted':
      return {
        ...base,
        quote: state.quote,
        next: 'Show the quote in its stated units. After confirmation run audio-dispatch with this job.'
      };
    case 'dispatched':
      return {
        ...base,
        next: 'Recover the task ID or result from the Cola tool call and pass it to audio-result. If the call definitely never executed, use audio-dispatch --unsent.'
      };
    case 'pending':
    case 'restore':
      return {
        ...base,
        call: toolCall({
          action:
            state.stage === 'restore' ? 'retry_audio_output' : 'get_audio',
          task_id: state.taskId,
          filename: job.filename
        })
      };
    case 'failed':
      return {
        ...base,
        taskId: state.taskId,
        ...(state.serviceError ? { serviceError: state.serviceError } : {}),
        next:
          String(state.serviceError?.code) === '33016'
            ? 'The service requested spoken words. Supply an actual quoted performance with the effects, then use separate and import the effects stem. Check the kept audio for stray speech before mixing.'
            : 'Inspect the original Cola error. Correct the input or explicitly authorize a new attempt and re-quote using audio-dispatch --requote.'
      };
    default:
      fail('AUDIO_STATE', 'Unrecognized audio job state');
  }
}
export async function readyNativeFiles(dir, book, lang) {
  const ready = new Set();
  for (const job of nativeJobs(dir, book, lang)) {
    const state = await stateFor(job);
    if (state.stage === 'ready' && (await intact(dir, job, state))) {
      for (const cue of job.cues) ready.add(cue.file);
    }
  }
  return ready;
}
export async function audioNext(dir, book, lang, strict = false) {
  const jobs = nativeJobs(dir, book, lang);
  for (const job of jobs) {
    let state = await stateFor(job);
    if (state.stage === 'ready') {
      if (await intact(dir, job, state)) continue;
      state = { ...state, stage: 'pending' }; // retrieve existing output and restore the project WAV
    }
    if (strict)
      fail(
        'AUDIO_NOT_READY',
        'Finish audio-next before rendering this edition',
        job.cues[0]
      );
    return instruction(job, state);
  }
  return { stage: 'complete', jobs: jobs.length, language: lang };
}
function findJob(dir, book, lang, key) {
  const job = nativeJobs(dir, book, lang).find((j) => j.key === key);
  if (!job)
    fail('AUDIO_JOB_CHANGED', 'Run audio-next to get the current job key');
  return job;
}
export async function audioDispatch(dir, book, lang, key, opts) {
  const job = findJob(dir, book, lang, key);
  const state = await stateFor(job);
  if (opts['skip-estimate'] && (opts.unsent || opts.requote))
    fail('AUDIO_DISPATCH_STATE', 'Choose one dispatch option per call');
  if (opts.requote && state.stage === 'failed') {
    await saveJSON(job.receipt, {
      stage: 'estimate',
      previousTaskId: state.taskId
    });
    return instruction(job, { stage: 'estimate' });
  }
  const skipEstimate =
    opts['skip-estimate'] === true && state.stage === 'estimate';
  if (
    state.stage !== 'quoted' &&
    !skipEstimate &&
    !(state.stage === 'dispatched' && opts.unsent)
  )
    fail(
      'AUDIO_DISPATCH_STATE',
      'A confirmed quote is required. Use audio-next to resume an existing task.'
    );
  await saveJSON(job.receipt, {
    ...state,
    ...(skipEstimate ? { estimateSkipped: true } : {}),
    stage: 'dispatched'
  });
  return {
    job: key,
    call: toolCall({
      action: 'create_audio',
      ...job.params,
      filename: job.filename
    })
  };
}

// Cola exposes either its ToolResult or the visible text. Preserve only IDs, paths and the quote.
function parseResult(raw) {
  let envelope;
  try {
    envelope = JSON.parse(raw);
  } catch {
    /* visible text */
  }
  const text = envelope?.content?.find((x) => x.type === 'text')?.text ?? raw;
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    const tail = text.lastIndexOf('\n\n{');
    if (tail >= 0)
      try {
        body = JSON.parse(text.slice(tail + 2));
      } catch {
        /* progress text */
      }
  }
  const details = envelope?.details;
  const data = body?.data;
  const taskId =
    details?.listenhubVoice?.taskId ??
    details?.task_id ??
    text.match(/(?:^|\s)task_id:\s*([^\s.]+)(?:\.|\s|$)/m)?.[1] ??
    data?.taskId ??
    data?.id;
  const paths =
    details?.producedFiles
      ?.filter((f) => f.source === 'listenhub.gen_audio')
      .map((f) => f.path) ??
    [...text.matchAll(/^Saved to: (.+)$/gm)].map((m) => m[1].trim());
  const status =
    details?.listenhubVoice?.taskStatus ??
    data?.status ??
    (paths.length ? 'success' : undefined);
  return {
    body,
    data,
    taskId,
    paths,
    status,
    nonExecution: details?.__toolCallBridgeNonExecution
  };
}
function chosenPath(cue, paths, data) {
  if (paths.length === 1 && !cue.track) return paths[0];
  const outputs = (data?.outputs ?? []).filter(
    (o) => typeof o?.url === 'string' && o.url.trim()
  );
  const indexes = outputs.flatMap((o, i) =>
    [o.trackType, o.name, o.type].includes(cue.track) && cue.track ? [i] : []
  );
  if (paths.length !== outputs.length || indexes.length !== 1)
    fail('AUDIO_TRACK', 'Select one returned track label for ' + cue.file, cue);
  return paths[indexes[0]];
}
async function importOutputs(dir, job, result, state) {
  const files = {};
  for (const cue of job.cues) {
    if (Object.hasOwn(files, cue.file)) continue;
    const source = chosenPath(cue, result.paths, result.data);
    if (
      typeof source !== 'string' ||
      !path.isAbsolute(source) ||
      !(await exists(source))
    )
      fail(
        'AUDIO_LOCAL_FILE',
        'Cola must save the selected media locally before import',
        cue
      );
    const dest = inside(dir, cue.file);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    const temp = dest + '.' + randomUUID() + '.wav';
    try {
      await run('ffmpeg', [
        '-v',
        'error',
        '-nostdin',
        '-i',
        source,
        '-map',
        '0:a:0',
        '-ar',
        '48000',
        '-c:a',
        'pcm_s16le',
        temp
      ]);
      files[cue.file] = await fileHash(temp);
      await fs.rename(temp, dest);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }
  await saveJSON(job.receipt, {
    ...state,
    stage: 'ready',
    model,
    modelEvidence:
      result.data?.model === model ? 'service-response' : 'gen_audio-contract',
    files
  });
  return {
    job: job.key,
    stage: 'ready',
    taskId: state.taskId,
    files: Object.keys(files)
  };
}
export async function audioResult(dir, book, lang, key, raw, explicitTask) {
  const job = findJob(dir, book, lang, key);
  const prior = await stateFor(job);
  const result = parseResult(raw ?? '');
  if (prior.stage === 'estimate' || prior.stage === 'quoted') {
    let quote;
    if (
      Number.isFinite(result.body?.estimatedCredits) &&
      result.body.estimatedCredits >= 0
    )
      quote = {
        billingSource: 'cola',
        estimatedCredits: result.body.estimatedCredits
      };
    if (
      result.body?.billingSource === 'custom_listenhub' &&
      result.body.estimate != null
    )
      quote = {
        billingSource: 'custom_listenhub',
        estimate: result.body.estimate
      };
    if (!quote)
      fail(
        'AUDIO_QUOTE',
        'Supply the result of estimate_audio_credits for this job'
      );
    const state = { stage: 'quoted', quote };
    await saveJSON(job.receipt, state);
    return instruction(job, state);
  }
  if (result.nonExecution && prior.stage === 'dispatched') {
    const state = {
      ...prior,
      stage: prior.estimateSkipped ? 'estimate' : 'quoted'
    };
    await saveJSON(job.receipt, state);
    return instruction(job, state);
  }
  const taskId = result.taskId ?? explicitTask ?? prior.taskId;
  if (
    typeof taskId !== 'string' ||
    !taskId.trim() ||
    [
      prior.taskId,
      explicitTask,
      result.taskId,
      result.data?.taskId,
      result.data?.id
    ].some((id) => id && id !== taskId)
  )
    fail('AUDIO_TASK_ID', 'Supply the matching task_id returned by Cola');
  if (result.data?.model && result.data.model !== model)
    fail('AUDIO_MODEL', 'Unexpected service model: ' + result.data.model);
  if (prior.stage === 'ready' && (await intact(dir, job, prior)))
    return { job: key, stage: 'ready', taskId };
  const stage =
    result.status === 'failed'
      ? result.data?.retryableOutput === true
        ? 'restore'
        : 'failed'
      : 'pending';
  const state = { ...prior, stage, taskId };
  if (
    result.status === 'failed' &&
    (result.data?.errorCode || result.data?.errorMessage)
  )
    state.serviceError = {
      code: result.data.errorCode ?? null,
      message: result.data.errorMessage ?? ''
    };
  await saveJSON(job.receipt, state); // durable even if decoding or saving the WAV fails
  if (result.paths.length && result.status === 'success')
    return importOutputs(dir, job, result, state);
  return instruction(job, state);
}

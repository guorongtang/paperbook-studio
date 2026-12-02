import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import {
  atomic,
  digest,
  exists,
  inside,
  readJSON,
  saveJSON,
  run,
  fileHash
} from './io.mjs';
const base = 'https://api.marswave.ai/openapi/v1/listenhub-voice',
  model = 'listenhub-voice-1.5';
// Same environment precedence and OpenAPI config location used by the ListenHub CLI.
export async function seedCredential(env = process.env, home = os.homedir()) {
  if (env.LISTENHUB_API_KEY?.trim())
    return { source: 'environment', key: env.LISTENHUB_API_KEY.trim() };
  const file = path.join(
    env.XDG_CONFIG_HOME || path.join(home, '.config'),
    'listenhub',
    'openapi.json'
  );
  try {
    const config = await readJSON(file);
    if (typeof config.apiKey === 'string' && config.apiKey.trim())
      return { source: 'ListenHub OpenAPI config', key: config.apiKey.trim() };
  } catch (e) {
    if (e.code !== 'ENOENT')
      throw Error('Cannot read the local ListenHub OpenAPI configuration');
  }
  return { source: 'missing' };
}
export async function record(dir, book, lang) {
  const pages = book.editions?.[lang];
  if (!pages) throw Error('No authored edition ' + lang);
  const native = pages.flatMap((p) =>
    (p.cues || []).filter((c) => c.colaAudio)
  );
  if (native.some((c) => c.seed))
    throw Error('Choose one audio provider per cue');
  const result = [];
  for (const p of pages)
    for (const cue of p.cues || []) {
      if (!cue.seed) continue;
      const file = inside(dir, cue.file),
        req = { ...cue.seed, model, audioConfig: { format: 'wav' } };
      if (!req.text) throw Error('Missing Seed prompt: ' + cue.id);
      const ticket = path.join(
        dir,
        '.paperbook',
        'receipts',
        digest(JSON.stringify(req)) + '.json'
      );
      let meta = (await exists(ticket)) ? await readJSON(ticket) : {};
      if (
        meta.model === model &&
        (await exists(file)) &&
        meta.audioHash === (await fileHash(file))
      ) {
        result.push(cue.id);
        continue;
      }
      const { key } = await seedCredential();
      if (!key)
        throw Error(
          'Configure ListenHub OpenAPI or set LISTENHUB_API_KEY to generate new audio. Imported audio and examples work offline.'
        );
      const request = async (endpoint, body) => {
        for (let tries = 0; tries < 6; tries++) {
          const res = await fetch(base + endpoint, {
            method: body ? 'POST' : 'GET',
            headers: {
              Authorization: 'Bearer ' + key,
              'Content-Type': 'application/json'
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
            signal: AbortSignal.timeout(90000)
          });
          if (res.status === 429) {
            const seconds = Number(res.headers.get('retry-after'));
            await delay((seconds > 0 ? Math.min(seconds, 120) : 20) * 1000);
            continue;
          }
          const data = await res.json();
          if (!res.ok || !data.data) {
            throw Error(
              'ListenHub ' +
                res.status +
                ': ' +
                String(
                  data.message || data.error?.message || 'unexpected response'
                ).slice(0, 220)
            );
          }
          return data.data;
        }
        throw Error('ListenHub rate limit persisted; rerun record to resume');
      };
      if (!meta.taskId) {
        const submitted = await request('/generate', req);
        if (!submitted.taskId) throw Error('Missing taskId');
        meta = { taskId: submitted.taskId };
        await saveJSON(ticket, meta);
      }
      for (let i = 0; i < 360; i++) {
        let status;
        try {
          status = await request('/tasks/' + encodeURIComponent(meta.taskId));
        } catch (e) {
          if (i % 10 === 9) throw e;
          await delay(5000);
          continue;
        }
        if (status.status === 'failed') {
          await fs.rename(ticket, ticket + '.failed-' + Date.now());
          throw Error('Seed job failed for ' + cue.id);
        }
        if (status.status !== 'success') {
          await delay(5000);
          continue;
        }
        if (status.model !== model)
          throw Error('Wrong returned model: ' + status.model);
        const res = await fetch(status.audioUrl, {
          signal: AbortSignal.timeout(120000)
        });
        if (!res.ok) throw Error('Cannot download Seed recording');
        const raw = ticket + '.received';
        await atomic(raw, Buffer.from(await res.arrayBuffer()));
        await fs.mkdir(path.dirname(file), { recursive: true });
        const temp = file + '.working.wav';
        try {
          await run('ffmpeg', [
            '-v',
            'error',
            '-y',
            '-i',
            raw,
            '-ar',
            '48000',
            '-c:a',
            'pcm_s16le',
            temp
          ]);
          await fs.rename(temp, file);
        } finally {
          await fs.rm(raw, { force: true });
          await fs.rm(temp, { force: true });
        }
        meta = { taskId: meta.taskId, model, audioHash: await fileHash(file) };
        await saveJSON(ticket, meta);
        result.push(cue.id);
        break;
      }
      if (!result.includes(cue.id))
        throw Error(
          'Recording still pending. Run record again to resume: ' + cue.id
        );
    }
  return {
    language: lang,
    recordings: result,
    ...(native.length ? { colaCues: native.length, next: 'audio-next' } : {})
  };
}

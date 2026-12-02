import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  root,
  cache,
  readJSON,
  exists,
  fileHash,
  run,
  freshDir
} from './io.mjs';
export async function exampleAsset(example, kind) {
  if (!['patience', 'river-post'].includes(example))
    throw Error('Unknown example: ' + example);
  const index = await readJSON(
    path.join(root, 'examples', example, 'release.json')
  );
  const a = index.assets[kind];
  if (!a)
    throw Error('Available assets: ' + Object.keys(index.assets).join(', '));
  const dir = path.join(cache, index.tag);
  await fs.mkdir(dir, { recursive: true });
  const dest = path.join(dir, a.name);
  if ((await exists(dest)) && (await fileHash(dest)) === a.sha256) return dest;
  const temp = dest + '.' + randomUUID() + '.part';
  try {
    const url =
      'https://github.com/guorongtang/paperbook-studio/releases/download/' +
      index.tag +
      '/' +
      a.name;
    const nativeDownload = async () => {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(15 * 60 * 1000)
      });
      if (!res.ok) throw Error('Release download: ' + res.status + ' ' + url);
      await pipeline(res.body, createWriteStream(temp, { flags: 'w' }));
    };
    // System curl honors the user's proxy settings on macOS, Windows and Linux.
    const proxyDownload = () =>
      run('curl', [
        '--fail',
        '--location',
        '--silent',
        '--show-error',
        '--retry',
        '3',
        '--connect-timeout',
        '20',
        '--max-time',
        '900',
        '--output',
        temp,
        url
      ]);
    const proxy = ['HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy'].some(
      (k) => process.env[k]
    );
    try {
      await (proxy ? proxyDownload : nativeDownload)();
    } catch (first) {
      try {
        await (proxy ? nativeDownload : proxyDownload)();
      } catch (second) {
        throw Error(
          'Release download failed: ' + first.message + '; ' + second.message
        );
      }
    }
    if (
      (await fs.stat(temp)).size !== a.bytes ||
      (await fileHash(temp)) !== a.sha256
    )
      throw Error('Release checksum mismatch: ' + a.name);
    await fs.rename(temp, dest);
    return dest;
  } finally {
    await fs.rm(temp, { force: true });
  }
}
export async function cloneExample(name, to) {
  const archive = await exampleAsset(name, 'project');
  return freshDir(to, async (d) => {
    await run('tar', ['-xzf', archive, '-C', d]);
    await readJSON(path.join(d, 'book.json'));
  });
}

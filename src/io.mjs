import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const cache =
  process.env.PAPERBOOK_CACHE ||
  path.join(os.homedir(), '.cache', 'paperbook-studio');
export const readJSON = async (p) => JSON.parse(await fs.readFile(p, 'utf8'));
export const digest = (value) =>
  createHash('sha256').update(value).digest('hex');
export async function fileHash(p) {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(p)) h.update(chunk);
  return h.digest('hex');
}
export async function atomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const part = file + '.' + randomUUID() + '.part';
  try {
    await fs.writeFile(part, data);
    await fs.rename(part, file);
  } finally {
    await fs.rm(part, { force: true });
  }
}
export const saveJSON = (p, v) => atomic(p, JSON.stringify(v, null, 2) + '\n');
export function inside(dir, relative) {
  if (
    typeof relative !== 'string' ||
    !relative ||
    relative.includes('\\') ||
    path.isAbsolute(relative) ||
    relative.split('/').includes('..')
  )
    throw Error('Expected a project-relative path: ' + relative);
  return path.resolve(dir, relative);
}
export async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
export function run(bin, args, { captureStderr, ...opts } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        ...opts
      }),
      out = [],
      err = [];
    proc.stdout?.on('data', (x) => out.push(x));
    proc.stderr?.on('data', (x) => err.push(x));
    proc.once('error', reject);
    proc.once('close', (c) =>
      c === 0
        ? resolve(Buffer.concat(captureStderr ? err : out))
        : reject(
            Error(
              bin +
                ' failed (' +
                c +
                '): ' +
                Buffer.concat(err).toString().slice(-2200)
            )
          )
    );
  });
}
export async function probe(file) {
  return JSON.parse(
    await run('ffprobe', [
      '-v',
      'error',
      '-show_streams',
      '-show_format',
      '-of',
      'json',
      file
    ])
  );
}
export async function locked(file, work) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  let handle;
  for (let pass = 0; pass < 2; pass++) {
    try {
      handle = await fs.open(file, 'wx');
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const owner = Number(await fs.readFile(file, 'utf8').catch(() => ''));
      let stale = false;
      if (Number.isSafeInteger(owner) && owner > 0) {
        try {
          process.kill(owner, 0);
        } catch (err) {
          stale = err.code === 'ESRCH';
        }
      }
      if (!stale || pass)
        throw Error(
          'Project has an active operation: ' + file + ' (PID ' + owner + ')'
        );
      const guard = file + '.reclaim';
      let recovery;
      try {
        recovery = await fs.open(guard, 'wx');
        if (Number(await fs.readFile(file, 'utf8').catch(() => '')) === owner)
          await fs.unlink(file);
      } finally {
        if (recovery) {
          await recovery.close();
          await fs.rm(guard, { force: true });
        }
      }
    }
  }
  try {
    await handle.writeFile(String(process.pid));
    return await work();
  } finally {
    await handle.close();
    await fs.rm(file, { force: true });
  }
}
export async function freshDir(dest, fill) {
  dest = path.resolve(dest);
  if (await exists(dest))
    throw Object.assign(
      Error(
        'Destination already exists. Choose a new subdirectory for --out inside your workspace: ' + dest
      ),
      {
        code: 'DESTINATION_EXISTS',
        location: dest
      }
    );
  await fs.mkdir(path.dirname(dest), { recursive: true });
  const temp = await fs.mkdtemp(path.join(path.dirname(dest), '.paperbook-'));
  try {
    await fill(temp);
    await fs.rename(temp, dest);
    return dest;
  } finally {
    await fs.rm(temp, { force: true, recursive: true });
  }
}
export function frameOf(value, fps = 30) {
  const raw = String(value),
    v = raw.split(':');
  if (
    !/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(raw) ||
    v.slice(1).some((x) => Number(x) >= 60)
  )
    throw Error('Expected seconds or mm:ss: ' + raw);
  return Math.round(v.reduce((a, b) => a * 60 + Number(b), 0) * fps);
}

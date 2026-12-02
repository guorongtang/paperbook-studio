import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import os from 'node:os';
import { root, inside, exists, run, probe } from './io.mjs';

export async function renderSession(
  dir,
  timeline,
  width,
  ratio = timeline.ratio ?? '16:9'
) {
  if (
    !['16:9', '9:16', '4:5'].includes(ratio) ||
    !Number.isSafeInteger(width) ||
    width < 64 ||
    width > 1920 ||
    width % 2
  )
    throw Error(
      'Choose a 16:9, 9:16 or 4:5 frame with an even width from 64 to 1920'
    );
  if (timeline.kind === 'patience' && ratio !== '16:9')
    throw Error(
      'The original film stage uses 16:9. Use the editable spread for portrait.'
    );
  const [rw, rh] = ratio.split(':').map(Number);
  const height = 2 * Math.round((width * rh) / rw / 2);
  const { chromium } = await import('playwright-core');
  const chrome = [
    process.env.PAPERBOOK_CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    process.env.PROGRAMFILES &&
      path.join(
        process.env.PROGRAMFILES,
        'Google/Chrome/Application/chrome.exe'
      ),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    chromium.executablePath()
  ].filter(Boolean);
  let exe;
  for (const c of chrome)
    if (await exists(c)) {
      exe = c;
      break;
    }
  if (!exe)
    throw Error(
      'Chrome or Chromium required. Set PAPERBOOK_CHROME or run npx playwright-core install chromium.'
    );
  const stageDir = path.join(root, 'stage'),
    threeDir = path.join(root, 'node_modules', 'three', 'build');
  const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.glb': 'model/gltf-binary'
  };
  let stream, origin;
  const server = http.createServer(async (req, res) => {
    try {
      if (
        req.headers.host !== new URL(origin).host ||
        (req.headers.origin && req.headers.origin !== origin)
      ) {
        res.writeHead(403).end();
        return;
      }
      const uri = decodeURIComponent(new URL(req.url, origin).pathname);
      if (req.method === 'POST' && uri === '/frames' && stream) {
        for await (const chunk of req)
          if (!stream.write(chunk)) await once(stream, 'drain');
        res.end();
        return;
      }
      if (req.method !== 'GET') {
        res.writeHead(405).end();
        return;
      }
      if (uri === '/timeline.json') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(timeline.kind === 'book' ? timeline : {}));
        return;
      }
      let base, relative;
      if (uri.startsWith('/stage/')) {
        base = stageDir;
        relative = uri.slice(7);
      } else if (uri.startsWith('/three/')) {
        base = threeDir;
        relative = uri.slice(7);
      } else if (uri.startsWith('/file/')) {
        base = dir;
        relative = uri.slice(6);
      } else if (
        timeline.kind === 'patience' &&
        /^\/(patience|remake|vendor|folio)\//.test(uri)
      ) {
        base = dir;
        relative = uri.slice(1);
      } else {
        res.writeHead(404).end();
        return;
      }
      const file = await fs.realpath(inside(base, relative)),
        baseReal = await fs.realpath(base);
      if (!file.startsWith(baseReal + path.sep) || !types[path.extname(file)]) {
        res.writeHead(403).end();
        return;
      }
      res.setHeader('Content-Type', types[path.extname(file)]);
      await pipeline(createReadStream(file), res);
    } catch {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: exe,
      headless: true,
      args:
        process.platform === 'darwin'
          ? [
              '--enable-gpu',
              '--use-angle=metal',
              '--disable-background-timer-throttling'
            ]
          : [
              '--enable-unsafe-swiftshader',
              '--disable-background-timer-throttling'
            ]
    });
    const page = await browser.newPage({
      viewport: { width, height },
      serviceWorkers: 'block'
    });
    await page.route('**/*', (r) =>
      r
        .request()
        .url()
        .startsWith(origin + '/')
        ? r.continue()
        : r.abort()
    );
    let fail;
    const failed = new Promise((_, reject) => {
      fail = reject;
    });
    failed.catch(() => {});
    page.on('pageerror', (e) => fail(e));
    page.on('response', (r) => {
      if (r.status() >= 400) fail(Error(r.status() + ' ' + r.url()));
    });
    const uri =
      timeline.kind === 'patience'
        ? '/patience/index.html'
        : '/stage/index.html';
    await page.goto(
      origin +
        uri +
        '?w=' +
        width +
        '&h=' +
        height +
        '&lang=' +
        encodeURIComponent(timeline.lang)
    );
    await Promise.race([
      failed,
      page.waitForFunction(
        () => window.isBuilt === true,
        {},
        { timeout: 120000 }
      )
    ]);
    return {
      async auditFrames(first, end) {
        return page.evaluate(
          ({ first, end, legacy }) => {
            const result = [];
            for (let f = first; f < end; f++) {
              let issues;
              if (legacy) {
                const state = window.probeAt(f / 30),
                  c = state.clearance;
                issues = c
                  ? Object.entries(c)
                      .filter(
                        ([k, v]) =>
                          ['width', 'head'].includes(k) &&
                          Number.isFinite(v) &&
                          v < -0.025
                      )
                      .map(([k]) => 'negative portal ' + k)
                  : [];
              } else issues = window.frameAt(f / 30, true);
              if (issues.length) result.push({ frame: f, issues });
            }
            return result;
          },
          { first, end, legacy: timeline.kind === 'patience' }
        );
      },
      async still(frame, out) {
        const data = await page.evaluate((f) => {
          window.frameAt(f / 30);
          return document
            .querySelector('canvas')
            .toDataURL('image/png')
            .split(',')[1];
        }, frame);
        await fs.writeFile(out, Buffer.from(data, 'base64'));
      },
      async picture(first, end, out) {
        const raw = out + '.h264';
        stream = createWriteStream(raw);
        await once(stream, 'open');
        let encoded;
        try {
          encoded = await Promise.race([
            failed,
            page.evaluate(
              async ({ first, end, software }) => {
                if (software) return false;
                const canvas = document.querySelector('canvas');
                const config = {
                  codec: 'avc1.64002a',
                  width: canvas.width,
                  height: canvas.height,
                  bitrate: canvas.width > 1000 ? 13000000 : 3800000,
                  framerate: 30,
                  latencyMode: 'realtime',
                  avc: { format: 'annexb' }
                };
                if (
                  !window.VideoEncoder ||
                  !(await VideoEncoder.isConfigSupported(config)).supported
                )
                  return false;
                let chunks = [],
                  err;
                const encoder = new VideoEncoder({
                  output(c) {
                    const b = new Uint8Array(c.byteLength);
                    c.copyTo(b);
                    chunks.push(b);
                  },
                  error(e) {
                    err = e;
                  }
                });
                encoder.configure(config);
                async function flush() {
                  await encoder.flush();
                  if (err) throw err;
                  if (chunks.length) {
                    const res = await fetch('/frames', {
                      method: 'POST',
                      body: new Blob(chunks)
                    });
                    if (!res.ok) throw Error('Frame transport failed');
                    chunks = [];
                  }
                }
                try {
                  for (let i = first; i < end; i++) {
                    window.frameAt(i / 30);
                    const v = new VideoFrame(canvas, {
                      timestamp: Math.round(((i - first) * 1e6) / 30),
                      duration: 33333
                    });
                    encoder.encode(v, { keyFrame: (i - first) % 30 === 0 });
                    v.close();
                    if ((i - first) % 30 === 29) await flush();
                  }
                  await flush();
                  return true;
                } finally {
                  encoder.close();
                }
              },
              {
                first,
                end,
                software: process.env.PAPERBOOK_FORCE_SOFTWARE === '1'
              }
            )
          ]);
          const ended = once(stream, 'finish');
          stream.end();
          await ended;
          stream = null;
          if (encoded) {
            const timed = raw + '.mp4';
            try {
              await run('ffmpeg', [
                '-v',
                'error',
                '-y',
                '-r',
                '30',
                '-i',
                raw,
                '-c:v',
                'copy',
                '-video_track_timescale',
                '15360',
                timed
              ]);
              const track = (await probe(timed)).streams[0];
              const codec = track.has_b_frames
                ? ['-vf', 'setpts=N/(30*TB)', '-r', '30', '-c:v', 'libx264']
                : [
                    '-c:v',
                    'copy',
                    '-bsf:v',
                    'setts=time_base=1/15360:pts=N*512:dts=N*512:duration=512'
                  ];
              await run('ffmpeg', [
                '-v',
                'error',
                '-y',
                '-i',
                timed,
                ...codec,
                '-video_track_timescale',
                '15360',
                out
              ]);
            } finally {
              await fs.rm(timed, { force: true });
            }
          } else {
            const scratch = await fs.mkdtemp(
              path.join(os.tmpdir(), 'paperbook-frames-')
            );
            try {
              for (let i = first; i < end; i++) {
                const b64 = await page.evaluate((f) => {
                  window.frameAt(f / 30);
                  return document
                    .querySelector('canvas')
                    .toDataURL('image/jpeg', 0.94)
                    .split(',')[1];
                }, i);
                await fs.writeFile(
                  path.join(
                    scratch,
                    String(i - first).padStart(7, '0') + '.jpg'
                  ),
                  Buffer.from(b64, 'base64')
                );
              }
              await run('ffmpeg', [
                '-v',
                'error',
                '-y',
                '-framerate',
                '30',
                '-i',
                path.join(scratch, '%07d.jpg'),
                '-c:v',
                'libx264',
                '-pix_fmt',
                'yuv420p',
                '-g',
                '30',
                '-crf',
                '18',
                out
              ]);
            } finally {
              await fs.rm(scratch, { recursive: true, force: true });
            }
          }
        } finally {
          stream?.destroy();
          stream = null;
          await fs.rm(raw, { force: true });
        }
        return encoded ? 'webcodecs-h264' : 'ffmpeg-jpeg-libx264';
      },
      async close() {
        try {
          await browser.close();
        } finally {
          server.closeAllConnections();
          server.close();
        }
      }
    };
  } catch (e) {
    try {
      await browser?.close();
    } finally {
      server.closeAllConnections();
      server.close();
    }
    throw e;
  }
}

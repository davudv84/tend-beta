// Render film.html deterministically.
//   node render.mjs stills <169|916> <t> [t...]          -> out/probe/<fmt>_<t>.png (1x)
//   node render.mjs chunk  <169|916> <dpr> <f0> <f1> <out.mp4>   -> frames [f0,f1) piped to ffmpeg (yuv444 crf 6 intermediate)
// Motion blur: N subframes accumulated inside the canvas over a 180-degree shutter, only in the FAST windows.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [mode, fmt, ...rest] = process.argv.slice(2);
const W = fmt === '916' ? 1080 : 1920, H = fmt === '916' ? 1920 : 1080, FPS = 60;
// windows with fast motion (slides, match-cut pullbacks, cursor, pass-through, mark assembly)
const FAST = [[7.15, 7.9], [11.1, 11.9], [16.3, 16.95], [18.2, 19.0], [19.6, 20.45], [21.3, 21.85], [25.6, 26.6], [26.55, 27.15], [28.0, 28.9], [36.9, 37.5], [37.65, 38.3], [38.6, 39.2]];
const subs = t => FAST.some(([a, b]) => t >= a && t <= b) ? 6 : 1;

async function open(dpr) {
  const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-threaded-animation', '--allow-file-access-from-files'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: dpr });
  await page.goto(`file://${HERE}/film.html?render=1&f=${fmt}`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
  await page.evaluate(() => {
    // accumulate subframes into the visible canvas (running mean)
    const cv = document.getElementById('c'); const acc = document.createElement('canvas'); acc.width = cv.width; acc.height = cv.height;
    const actx = acc.getContext('2d'), ctx = cv.getContext('2d');
    window.frameAt = async (t, n) => {
      if (n === 1) { await window.seek(t); return; }
      for (let i = 0; i < n; i++) {
        await window.seek(t + ((i + .5) / n - .5) * .5 / 60);
        actx.globalAlpha = 1 / (i + 1); actx.drawImage(cv, 0, 0);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(acc, 0, 0);
    };
  });
  return { browser, page };
}
const raf2 = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

if (mode === 'stills') {
  const { browser, page } = await open(1);
  mkdirSync(`${HERE}/out/probe`, { recursive: true });
  for (const ts of rest) {
    const t = parseFloat(ts);
    await page.evaluate(([t, n]) => window.frameAt(t, n), [t, subs(t)]); await raf2(page);
    await page.screenshot({ path: `${HERE}/out/probe/${fmt}_${t.toFixed(2)}.png` });
  }
  await browser.close();
} else if (mode === 'chunk') {
  const [dpr, f0, f1, out] = [parseFloat(rest[0]), parseInt(rest[1]), parseInt(rest[2]), rest[3]];
  let { browser, page } = await open(dpr);
  const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-rc-lookahead', '8', '-threads', '2', '-crf', '6', '-pix_fmt', 'yuv444p', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let f = f0; f < f1; f++) {
    const t = f / FPS;
    let buf;
    for (let tries = 0; ; tries++) {  // a crashed renderer is relaunched; seek(t) is pure, so the frame is identical
      try {
        await page.evaluate(([t, n]) => window.frameAt(t, n), [t, subs(t)]); await raf2(page);
        buf = await page.screenshot({ type: 'png' }); break;
      } catch (e) {
        if (tries >= 3) throw e;
        console.log(`${out}: frame ${f} failed (${e.message.split('\n')[0]}), relaunching`);
        await browser.close().catch(() => {}); ({ browser, page } = await open(dpr));
      }
    }
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if ((f - f0) % 120 === 0) console.log(`${out}: frame ${f} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r));
  await browser.close();
  console.log(`${out}: done ${f1 - f0} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

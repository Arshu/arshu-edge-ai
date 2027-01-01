// arshu-edge-ai: runs the verification and records it. The buttons of the Walkthrough page start it, or:
//   node record.mjs [--walkthrough] [part id ...]     (in the workspace folder, with the helper and the session's browser open)
// No assistant drives or answers it, so it costs no tokens. It never presses Start a pod: nothing is rented. The parts that run a module's
// steps press Run only on a pod that is already running (and has the GPUs the module needs); without one they are left out. Answers already given in the lessons are set aside and put back.
// The workspace and user folders are masked and saved computers are hidden in the recorded pages. Output: ArshuCaptures/la-verify/ (git-ignored).
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = process.cwd();
const LOCAL = path.join(WORKSPACE, '.local');
const OS = { win32: 'win64', darwin: 'osxarm64' }[process.platform] || 'linux64';
const STATUS = path.join(LOCAL, 'record.json');
const argv = process.argv.slice(2);
// --walkthrough: the short demonstration (the introduction and Get set up), kept apart from the verification: the website's gif comes from it
const WALK = argv.includes('--walkthrough');
const only = WALK ? ['00'] : argv;
const OUT = path.join(WORKSPACE, 'ArshuCaptures', WALK ? 'la-walkthrough' : 'la-verify');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const status = (running, line) => { fs.mkdirSync(LOCAL, { recursive: true }); fs.writeFileSync(STATUS, JSON.stringify({ running, line, pid: process.pid })); console.log(line); };
const cell = (t) => String(t || '').replace(/\|/g, '/').replace(/\s+/g, ' ');
const pageName = (p) => `${p.id}-${p.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48)}.md`;

function writePage(p, r) {
  const section = (title, text) => (text ? [`## ${title}`, text, ''] : []);
  const how = p.checks ? p.checks.map((c, i) => `${i + 1}. ${c.name}`) : p.gpus ? ['1. every step of the module, run on the pod, ends "Finished OK"', '2. every item of the completion list is ticked by the output'] : p.intro ? ['1. Get set up lists the models and the pods']
    : ['1. a prediction is typed and the expectation shown', '2. the command of a step can be read before it is run', '3. a check question answered with its right choice is marked right'];
  fs.mkdirSync(path.join(OUT, OS), { recursive: true });
  fs.writeFileSync(path.join(OUT, OS, r.page), [`# ${p.id} ${p.title}`, '',
    ...section('What it does', p.task), ...section('Cost', p.gpus ? 'No assistant request is made. The steps run on a rented RunPod pod, which costs money while it exists.' : 'No assistant request is made and no pod is rented.'), ...section('How to verify', how.join('\n')),
    ...section('Result', `${r.result}${r.note ? ` (${r.note})` : ''} on ${r.date}`),
    ...section('Evidence', r.media ? `- [page](media/${p.id}.gif) / [mp4](media/${p.id}.mp4)` : 'No recording: the check reads the helper, nothing shows on the page.'),
    '[Back to the index](../README.md)', ''].join('\n'));
}

function writeIndex(results) {
  const store = path.join(OUT, 'results.json');
  // a part not run this time (a pod part without a pod) keeps its last result
  const kept = readJson(store, []).filter((r) => parts.some((p) => p.id === r.id));
  const rows = [...kept.filter((r) => !results.some((x) => x.id === r.id)), ...results].sort((a, b) => a.id.localeCompare(b.id));
  fs.writeFileSync(store, JSON.stringify(rows, null, 2));
  const count = (k) => rows.filter((r) => r.result === k).length;
  const summary = `${count('pass')} passed, ${count('FAIL')} failed`;
  fs.writeFileSync(path.join(OUT, 'README.md'), ['# Verification: Edge AI Learning', '', `Run by the skill itself in the session's browser: ${summary}.`, '',
    '## Scenarios', '', '| # | Task | Document | Media | Result | Run | Clip | Date |', '|---|------|----------|-------|--------|-----|------|------|',
    ...rows.map((r) => `| ${r.id} | ${cell(r.task)} | [${r.id} ${OS}](${OS}/${r.page}) | ${r.media ? `[media](#media-${r.id})` : ''} | ${OS}: ${r.result}${r.note ? ` (${cell(r.note)})` : ''} | ${r.seconds} s | ${r.clip === undefined ? '' : `${r.clip} s`} | ${OS}: ${r.date} |`), '',
    '## Media', '',
    ...rows.filter((r) => r.media).flatMap((r) => [`### Media ${r.id}`, '', '| OS | Links |', '|----|-------|', `| **${OS}** | [page](${OS}/media/${r.id}.gif) / [mp4](${OS}/media/${r.id}.mp4) |`, '']),
  ].join('\n'));
  return summary;
}

// ------------------------------------------------------------------ recording: DevTools screencast frames, joined by ffmpeg
const ffmpeg = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;
let frames = null;
function makeMedia(sent, end, base) {
  const list = sent.filter((f, i) => i === 0 || f.data !== sent[i - 1].data);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'la-frames-'));
  const lines = [];
  let length = 0;
  list.forEach((f, i) => {
    const name = `${String(i).padStart(5, '0')}.png`;
    fs.writeFileSync(path.join(dir, name), Buffer.from(f.data, 'base64'));
    const seconds = Math.min(2.5, Math.max(0.04, ((list[i + 1]?.at ?? end) - f.at) / 1000));
    length += seconds;
    lines.push(`file '${name}'`, `duration ${seconds.toFixed(3)}`);
  });
  lines.push(`file '${String(list.length - 1).padStart(5, '0')}.png'`);
  fs.writeFileSync(path.join(dir, 'list.txt'), lines.join('\n'));
  const make = (...out) => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'list.txt', ...out], { cwd: dir, windowsHide: true, encoding: 'utf8' });
    if (r.status !== 0) throw new Error('ffmpeg: ' + String(r.stderr).trim().split('\n')[0]);
  };
  // frames that differ by next to nothing (a blinking caret, a status line repainted) are one picture, which lasts at most 1.2 s; the end is held 1.5 s
  const still = "fps=8,mpdecimate=hi=3072:lo=640:frac=0.5,setpts='if(eq(N,0),0,PREV_OUTPTS+min(PTS-PREV_INPTS,1.2/TB))',fps=8,tpad=stop_mode=clone:stop_duration=1.5";
  try {
    make('-filter_complex', `${still},scale=800:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, `${base}.gif`);
    make('-vf', `${still},scale=trunc(iw/2)*2:-2`, '-pix_fmt', 'yuv420p', `${base}.mp4`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return Math.round(Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `${base}.mp4`], { windowsHide: true, encoding: 'utf8' }).stdout) || length);
}

// hides the cost bar and the saved computers, and masks the workspace and user folders in the page's text
const masking = (pairs) => `(()=>{if(window.__laMask){window.__laMask.splice(0,Infinity,...${JSON.stringify(pairs)});return}const pairs=window.__laMask=${JSON.stringify(pairs)};
const fix=(n)=>{let t=n.nodeValue;for(const[a,b]of pairs)t=t.split(a).join(b);if(t!==n.nodeValue)n.nodeValue=t};
const walk=(root)=>{if(root.nodeType===3)return fix(root);const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode()))fix(n)};
const start=()=>{const s=document.createElement('style');s.textContent='#jc-costbar,#la-rec,.sshlist{display:none!important}';document.documentElement.appendChild(s);walk(document.documentElement);
new MutationObserver((list)=>{for(const m of list){if(m.type==='characterData')fix(m.target);else m.addedNodes.forEach(walk)}}).observe(document.documentElement,{subtree:true,childList:true,characterData:true})};
document.documentElement?start():addEventListener('DOMContentLoaded',start)})()`;

// ------------------------------------------------------------------ main
// the parts: beside tools/ in the downloaded skill, under skills/ in a copy of the repository
const LIST = [path.join(HERE, '..', 'verification.json'), path.join(HERE, '..', 'skills', 'arshu-edge-ai', 'verification.json')].find((f) => fs.existsSync(f));
const parts = JSON.parse(fs.readFileSync(LIST, 'utf8'));
const results = [];
let page, base, stored = null, browser;

async function smooth(loc, block = 'center') {
  await loc.evaluate((e, b) => e.scrollIntoView({ block: b, behavior: 'smooth' }), block);
  for (let i = 0, last = null; i < 30; i++) {
    await sleep(120);
    const at = await loc.evaluate((e) => Math.round(e.getBoundingClientRect().top));
    if (at === last) break;
    last = at;
  }
  await sleep(200);
}
// a pointer drawn into the page: a page capture has no system pointer
async function click(loc) {
  await loc.scrollIntoViewIfNeeded();
  const box = await loc.boundingBox();
  if (box) await page.evaluate(([x, y]) => {
    let dot = document.getElementById('la-pointer');
    if (!dot) { dot = document.createElement('div'); dot.id = 'la-pointer'; dot.style.cssText = 'position:fixed;z-index:2147483647;width:18px;height:18px;margin:-9px;border-radius:50%;border:3px solid #d00;pointer-events:none;transition:left .4s,top .4s;left:50%;top:50%'; document.documentElement.append(dot); }
    const zoom = Number(document.documentElement.style.zoom) || 1;
    dot.getBoundingClientRect(); dot.style.left = x / zoom + 'px'; dot.style.top = y / zoom + 'px';
  }, [box.x + box.width / 2, box.y + box.height / 2]);
  await sleep(500);
  await loc.click();
}

const zoom = () => page.evaluate(() => { document.documentElement.style.zoom = '0.9'; });

// a wait for a command is not shown: of the frames that arrived during it only the last is kept
async function cut(wait) {
  await sleep(800);
  const from = frames?.length || 0;
  await wait();
  if (frames && frames.length > from) frames.splice(from, frames.length - from - 1);
}

// every step of a module, in order, then the completion list the page ticks from what ran
async function runModule(p) {
  await page.goto(base + p.page); await page.waitForLoadState('networkidle'); await zoom(); await sleep(2500);
  await smooth(page.locator('.podtarget'), 'start'); await sleep(1800);
  const bars = page.locator('.runbar[data-run]');
  for (let i = 0, n = await bars.count(); i < n; i++) {
    const bar = bars.nth(i), id = await bar.getAttribute('data-run');
    if (!(await bar.locator('button.run').isVisible())) continue;
    await smooth(bar); await sleep(500);
    await click(bar.locator('button.run'));
    const yes = bar.locator('.confirm .go');
    if (await yes.count()) await click(yes);
    const head = bar.locator('.out-h');
    let said = '';
    await cut(async () => { for (let t = 0; t < 3600; t++) { said = await head.innerText().catch(() => ''); if (said && !/^Running/.test(said)) return; await sleep(500); } });
    await sleep(300);
    const out = bar.locator('.out');
    await smooth(out, (await out.evaluate((e) => e.getBoundingClientRect().height > innerHeight * 0.75)) ? 'end' : 'center');
    if (!/^Finished OK/.test(said)) throw new Error(`${id}: ${said}`);
    await sleep(900);
  }
  const box = page.locator('[data-evidence]').last();
  await smooth(box); await sleep(500); await click(box.locator('.evcheck')); await sleep(2000);
  const missing = await box.locator('li[data-ev]').evaluateAll((items) => items.filter((li) => !li.querySelector('.ic.ok')).map((li) => li.innerText.replace(/\s+/g, ' ')));
  if (missing.length) throw new Error('not ticked: ' + missing[0]);
}

async function intro() {
  await page.goto(base + 'index.html'); await zoom(); await sleep(1200);
  await smooth(page.getByRole('heading', { name: 'What you will do' })); await sleep(1400);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await sleep(900);
  await click(page.locator('.topnav').first().getByRole('link', { name: 'Get set up' }));
  await page.locator('#model .modellist > *').first().waitFor({ timeout: 60000 });
  await page.locator('#pods .podlist > *').first().waitFor({ timeout: 60000 });
  await zoom(); await sleep(1400);
  for (const id of ['model', 'pods']) { await smooth(page.locator(`#${id} h2`), 'start'); await sleep(1800); }
}

// one lesson, read and answered: nothing on the page that rents or runs is pressed
async function lesson(p) {
  await page.goto(base + p.page); await page.waitForLoadState('networkidle'); await zoom(); await sleep(1500);
  const box = page.locator('.box.predict:visible').first();
  await smooth(box);
  const ta = box.locator('textarea');
  await click(ta); await ta.pressSequentially(p.predict, { delay: 30 });
  await sleep(400); await click(box.locator('.reveal')); await sleep(1600);
  const preview = page.locator('details.preview:visible').first();
  await smooth(preview); await click(preview.locator('summary')); await sleep(1800);
  const q = page.locator('.q[data-q]:visible').first();
  await smooth(q); await sleep(500);
  await click(q.locator(`input[value="${await q.getAttribute('data-answer')}"]`)); await sleep(400);
  await click(q.locator('.check')); await sleep(1500);
  if (!/\bright\b/.test(await q.getAttribute('class'))) throw new Error('the right answer is not marked right');
}

const mine = () => Object.entries(localStorage).filter(([k]) => k.startsWith('nvl:'));
const restore = (own) => { for (const k of Object.keys(localStorage)) if (k.startsWith('nvl:')) localStorage.removeItem(k); for (const [k, v] of own) localStorage.setItem(k, v); };

try {
  status(true, 'starting');
  const helper = readJson(path.join(LOCAL, 'helper.json'), null);
  if (!helper) throw new Error('no helper: start the workshop first');
  base = helper.url;
  const session = readJson(process.env.SKILL_SESSION || '', null)
    ?? readJson(path.join(WORKSPACE, '.agent-session', 'session.json'), null)
    ?? readJson(path.join(WORKSPACE, '.arshu', 'arshu-launcher', 'session.json'), null);
  const cdp = process.env.ARSHU_CDP || session?.cdp;
  if (!cdp) throw new Error('no session browser: start the launcher first');
  let run = parts.filter((p) => !only.length || only.includes(p.id));
  if (!run.length) throw new Error('no such part: ' + only.join(' '));
  const { chromium } = createRequire(import.meta.url)(path.join(session?.playwright || path.join(os.homedir(), '.arshu-browser', 'node'), 'node_modules', 'playwright-core'));
  browser = await chromium.connectOverCDP(cdp);
  page = await browser.contexts()[0].newPage();
  await page.emulateMedia({ colorScheme: null });   // or attaching turns a dark browser's page light
  const pairs = [[WORKSPACE, '<workspace>'], [WORKSPACE.replace(/\\/g, '/'), '<workspace>'], [os.homedir(), '<home>'], [os.homedir().replace(/\\/g, '/'), '<home>']];
  await page.addInitScript(masking(pairs));
  await page.goto(base + 'index.html');
  await page.bringToFront();
  const pod = await page.evaluate(async () => (await (await fetch('/api/runpod', { headers: { 'x-helper-token': window.__HELPER.token } })).json()).pod);
  run = run.filter((p) => !p.gpus || (pod?.ready && pod.count >= p.gpus));
  if (!run.length) throw new Error('these parts need a running pod: start one from the lesson page');
  stored = await page.evaluate(mine);
  await page.evaluate(restore, []);
  const cdpSession = await page.context().newCDPSession(page);
  cdpSession.on('Page.screencastFrame', (f) => { frames?.push({ data: f.data, at: Date.now() }); cdpSession.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  fs.mkdirSync(path.join(OUT, OS, 'media'), { recursive: true });
  const takes = [];
  let n = 0;
  for (const p of run) {
    status(true, `${++n}/${run.length} ${p.id} ${p.title}`);
    const r = { id: p.id, title: p.title, task: p.task, page: pageName(p), result: 'pass', media: false, clean: true, note: '', date: new Date().toISOString().slice(0, 10) };
    results.push(r);
    const started = Date.now();
    try {
      if (p.checks) {
        if (!page.url().startsWith(base)) await page.goto(base + 'index.html');
        for (const c of p.checks) if (!(await page.evaluate(c.eval))) throw new Error('not so: ' + c.name);
      } else {
        if (ffmpeg) { frames = []; await cdpSession.send('Page.startScreencast', { format: 'png', maxWidth: 1280, maxHeight: 800 }); }
        if (p.intro) await intro(); else await (p.gpus ? runModule(p) : lesson(p));
        await sleep(800);
      }
    } catch (e) { r.result = 'FAIL'; r.note = e.message.split('\n')[0]; console.log(e.message.slice(0, 900)); }
    if (frames) {
      await cdpSession.send('Page.stopScreencast').catch(() => {});
      if (frames.length) takes.push({ p, r, taken: frames, end: Date.now() });
      frames = null;
    }
    r.seconds = Math.round((Date.now() - started) / 1000);
  }
  status(true, 'making the GIFs and videos');
  for (const { p, r, taken, end } of takes) {
    try { r.clip = makeMedia(taken, end, path.join(OUT, OS, 'media', p.id)); r.media = true; } catch (e) { r.note += ` ${e.message}`; }
  }
  for (const p of run) { const r = results.find((x) => x.id === p.id); if (r) writePage(p, r); }
} catch (e) {
  results.length = 0;
  status(false, e.message.split('\n')[0]);
  process.exitCode = 1;
} finally {
  if (page) {
    if (stored) await page.evaluate(restore, stored).catch(() => {});
    await page.close().catch(() => {});
  }
  if (browser) await browser.close().catch(() => {});   // a browser connected to is only disconnected
  if (results.length) {
    fs.mkdirSync(OUT, { recursive: true });
    status(false, writeIndex(results));
    process.exitCode = results.some((r) => r.result === 'FAIL') ? 1 : 0;
  }
}

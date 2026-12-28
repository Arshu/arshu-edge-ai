#!/usr/bin/env node
// helper.mjs: the workshop's local helper. It serves the lesson pages and runs the lesson steps on the rented RunPod pod. The twin of
// local-ai-learning's helper.mjs: the same safety rules, API route names and .local files.
//
//   node helper.mjs [--workspace <dir>] [--site <dir>] [--port 8765]
//
// Safety, by construction:
//   * it listens on 127.0.0.1 only;
//   * every /api call needs the token the helper put in the page it served, and a Host/Origin of its own (no cross-site calls);
//   * the page never sends a command: it sends a block id, and the helper looks the command up in runs.json, which the build made
//     from the workshop text;
//   * nothing is rented except by the Start a pod button, after the learner saw the price.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SshBook, BashShell } from './ssh.mjs';
import { RunPod } from './runpod.mjs';
import { ROLES, loadPods, choosePod, setMinutes, addPod, removePod } from './pods.mjs';
import { allModels, addModel, removeModel, chosenModel, smallModel, chooseModel, withModel } from './models.mjs';
import { prepareScript } from './prepare.mjs';
import { note, summary, billing } from './usage.mjs';
import { resultFile } from './results.mjs';

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : dflt; };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.resolve(arg('workspace', process.cwd()));
const SITE = path.resolve(arg('site', path.join(HERE, '..', 'site')));
const LOCAL = path.join(WORKSPACE, '.local');
const TOKEN = crypto.randomBytes(16).toString('hex');
const START_PORT = Number(arg('port', '8765'));

fs.mkdirSync(LOCAL, { recursive: true });

const book = new SshBook(LOCAL);
const runpod = new RunPod(LOCAL, book);
/** What BashShell runs on: the pod that exists now. */
const podTarget = { load: () => runpod.conn(), bash: (conn) => book.bash(conn), once: (script, { cfg }) => book.once(cfg, script) };
const shells = new Map();
let billedAt = 0, billedError = '';
const prepared = new Set();
const shell = (id) => { if (!shells.has(id)) shells.set(id, new BashShell(podTarget)); return shells.get(id); };
const drop = () => { for (const s of shells.values()) s.kill(); shells.clear(); prepared.clear(); };
const running = () => [...shells.values()].some((s) => s.current);
const roleOf = (lesson) => (lesson === 'module-4' ? 'multi' : 'single');

const runsFile = () => path.join(SITE, 'runs.json');
const loadRuns = () => { try { return JSON.parse(fs.readFileSync(runsFile(), 'utf8')); } catch { return {}; } };
const evidenceFile = path.join(LOCAL, 'evidence.json');
const loadEvidence = () => { try { return JSON.parse(fs.readFileSync(evidenceFile, 'utf8')); } catch { return {}; } };
const saveEvidence = (e) => fs.writeFileSync(evidenceFile, JSON.stringify(e, null, 2));

/** What record.mjs says of its run; a run whose process is gone is over. */
function recording() {
  let s; try { s = JSON.parse(fs.readFileSync(path.join(LOCAL, 'record.json'), 'utf8')); } catch { return { running: false, line: '' }; }
  if (s.running) { try { process.kill(s.pid, 0); } catch { s.running = false; s.line = 'The run stopped before it finished.'; } }
  return { running: !!s.running, line: String(s.line || '') };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };

/** The learner's saved, edited version of a step replaces its script for this one run (the step's checks, limits and place still come from the workshop). */
function takeEdited(entry, text) {
  if (text == null) return { entry };
  if (typeof text !== 'string' || !text.trim() || text.length > 20000 || text.includes('\u0000')) return { error: 'The edited version of this step is not valid (empty, too long or binary). Restore it and try again.' };
  return { entry: { ...entry, script: text, edited: true } };
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((ok, bad) => {
    let s = '';
    req.on('data', (d) => { s += d; if (s.length > 1e6) { bad(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
  });
}

function sameOrigin(req, port) {
  const host = req.headers.host || '';
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false;
  const origin = req.headers.origin;
  return !origin || origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

function staticFile(req, res, port) {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  if (rel.startsWith('/results/')) {
    if (!sameOrigin(req, port)) return send(res, 403, 'forbidden', 'text/plain');
    const r = resultFile(path.join(WORKSPACE, 'ArshuCaptures', 'la-verify'), rel.slice('/results/'.length));
    return send(res, r.status, r.body, r.contentType);
  }
  const file = path.resolve(SITE, '.' + rel);
  if (file !== SITE && !file.startsWith(SITE + path.sep)) return send(res, 403, 'forbidden', 'text/plain');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'not found', 'text/plain');
  if (path.basename(file) === 'runs.json') return send(res, 404, 'not found', 'text/plain'); // the commands stay server-side
  const ext = path.extname(file).toLowerCase();
  let body = fs.readFileSync(file);
  if (ext === '.html') {
    body = Buffer.from(body.toString('utf8').replace('</head>', `<script>window.__HELPER=${JSON.stringify({ token: TOKEN })}</script></head>`), 'utf8');
  }
  send(res, 200, body, MIME[ext] || 'application/octet-stream');
}

/** What the lessons need and whether the setup gives it, for Get set up. */
function lessonTabs() {
  const key = runpod.source(), why = (gpus) => (key ? `Runs on a rented RunPod pod with ${gpus}.` : 'Add a RunPod API key below.');
  const tab = (id, title, gpus) => ({ id, title, ok: !!key, why: why(gpus) });
  return [tab('module-1', 'Module 1', 'one GPU'), tab('module-2', 'Module 2', 'one GPU'), tab('module-3', 'Module 3', 'one GPU'),
    tab('module-4', 'Module 4', 'two GPUs'), tab('module-5', 'Module 5', 'one GPU'),
    { id: 'intel', title: 'Intel over SSH', ok: false, why: 'No lesson uses it yet. A computer saved below is kept for it.' }];
}

const modelView = () => ({ chosen: chosenModel(LOCAL).id, small: smallModel(LOCAL).id, models: allModels(LOCAL) });

async function api(req, res, port) {
  if (!sameOrigin(req, port)) return send(res, 403, { error: 'This page is not allowed to call the helper.' });
  if (req.headers['x-helper-token'] !== TOKEN) return send(res, 401, { error: 'Open the lesson from the workshop launcher: this page has no helper token.' });
  const url = new URL(req.url, 'http://x').pathname;
  const post = req.method === 'POST';

  if (url === '/api/state') return send(res, 200, { helper: true, workspace: WORKSPACE, lab: LOCAL });
  if (url === '/api/runpod/account' && !post) {
    try { return send(res, 200, { key: !!runpod.source(), pods: runpod.source() ? await runpod.account() : [] }); } catch (e) { return send(res, 200, { key: true, pods: [], error: e.message }); }
  }
  if (url === '/api/usage') {
    // RunPod is asked at most once a minute; without it the provisioned costs still show
    if (runpod.source() && (new URL(req.url, 'http://x').searchParams.has('fresh') || Date.now() - billedAt > 60000)) {
      billedAt = Date.now();
      try { await billing(LOCAL, (from, to) => runpod.billed(from, to)); billedError = ''; } catch (e) { billedError = e.message; }
    }
    return send(res, 200, { ...summary(LOCAL), billedError });
  }
  if (url === '/api/tabs') return send(res, 200, { lessons: lessonTabs() });
  if (url === '/api/recordings') {
    const stores = ['la-verify', 'la-walkthrough'].map((d) => path.join(WORKSPACE, 'ArshuCaptures', d));
    const sizeOf = (p) => { try { const s = fs.statSync(p); return s.isDirectory() ? fs.readdirSync(p).reduce((n, f) => n + sizeOf(path.join(p, f)), 0) : s.size; } catch { return 0; } };
    if (post) {
      if (recording().running) return send(res, 409, { error: 'A verification run is going.' });
      try { for (const p of stores) fs.rmSync(p, { recursive: true, force: true }); } catch (e) { return send(res, 409, { error: 'Not everything could be removed: ' + e.message }); }
    }
    return send(res, 200, { size: stores.reduce((n, p) => n + sizeOf(p), 0) });
  }
  if (url === '/api/record') {
    if (post) {
      if (recording().running) return send(res, 409, { error: 'A run is already going.' });
      const { walkthrough } = await readBody(req);
      const child = spawn(process.execPath, [path.join(HERE, 'record.mjs'), ...(walkthrough === true ? ['--walkthrough'] : [])], { cwd: WORKSPACE, stdio: 'ignore', windowsHide: true });
      fs.writeFileSync(path.join(LOCAL, 'record.json'), JSON.stringify({ running: true, line: 'starting', pid: child.pid }));
      return send(res, 200, { ok: true });
    }
    return send(res, 200, recording());
  }
  if (url === '/api/model') {
    if (post) {
      if (running()) return send(res, 409, { error: 'A lesson step is running.' });
      try {
        const body = await readBody(req);
        if (body.add) await addModel(LOCAL, body.add);
        else if (body.remove) removeModel(LOCAL, String(body.remove));
        else if (body.small) chooseModel(LOCAL, String(body.small), 'small');
        else chooseModel(LOCAL, String(body.id));
      } catch (e) { return send(res, 400, { error: e.message }); }
    }
    return send(res, 200, modelView());
  }
  if (url === '/api/pods') {
    if (post) {
      try {
        const body = await readBody(req);
        if (body.add) addPod(LOCAL, body.add);
        else if (body.remove) removePod(LOCAL, String(body.remove));
        else if (body.minutes) setMinutes(LOCAL, Number(body.minutes));
        else choosePod(LOCAL, String(body.role), String(body.id));
      } catch (e) { return send(res, 400, { error: e.message }); }
    }
    return send(res, 200, loadPods(LOCAL));
  }
  if (url === '/api/ssh' && !post) return send(res, 200, book.view());
  if (post && (url === '/api/ssh/connect' || url === '/api/ssh/remove')) {
    let computer = '';
    const began = Date.now(), logged = (ok) => { if (computer) note(LOCAL, { kind: 'ssh', computer, seconds: (Date.now() - began) / 1000, ok }); };
    try {
      const body = await readBody(req);
      if (url === '/api/ssh/remove') return send(res, 200, book.remove(String(body.id)));
      computer = [body.user, body.host].filter(Boolean).join('@').slice(0, 80); // never the password
      const r = await book.connect(body);
      if (!r.trust) logged(true); // a question about the host's identity is not a connection yet
      return send(res, 200, r);
    } catch (e) { logged(false); return send(res, 400, { error: e.message }); }
  }
  if (url === '/api/runpod' && !post) {
    try { return send(res, 200, await runpod.refresh()); } catch (e) { return send(res, 200, { ...runpod.view(), error: e.message }); }
  }
  if (url.startsWith('/api/runpod/') && post) {
    try {
      const body = await readBody(req), role = ROLES[body.role] ? body.role : 'single';
      if (url === '/api/runpod/key') return send(res, 200, await runpod.setKey(body.key));
      if (url === '/api/runpod/forget') return send(res, 200, runpod.forgetKey());
      if (url === '/api/runpod/offers') return send(res, 200, { offers: await runpod.offers() });
      if (url === '/api/runpod/plan') return send(res, 200, { plan: await runpod.plan(role, chosenModel(LOCAL)) });
      if (url === '/api/runpod/start') return send(res, 200, await runpod.start({ role, model: chosenModel(LOCAL), maxPerHr: Number(body.maxPerHr) }));
      if (url === '/api/runpod/remove') { drop(); return send(res, 200, await runpod.remove()); }
    } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (url === '/api/reset' && post) { drop(); return send(res, 200, { ok: true }); }
  if (url === '/api/run' && post) {
    const { block, script: edited } = await readBody(req);
    let entry = loadRuns()[block];
    if (!entry || entry.where !== 'server') return send(res, 404, { error: 'That step cannot be run from here: copy it instead.' });
    entry = { ...entry, script: withModel(entry.script, chosenModel(LOCAL), smallModel(LOCAL)) };
    const own = takeEdited(entry, edited); if (own.error) return send(res, 400, { error: own.error }); entry = own.entry;
    const pod = runpod.view().pod;
    if (!pod?.ready) return send(res, 412, { error: pod ? 'The pod is still starting. Wait until it says ready.' : 'No pod is running: start one in the box at the top of the lesson.' });
    const need = ROLES[roleOf(entry.lesson)].count;
    if (pod.count < need) return send(res, 412, { error: `This lesson needs ${need} GPUs and the running pod has ${pod.count}. Remove it and start the pod offered at the top of the lesson.` });
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    const emit = (o) => res.write(JSON.stringify(o) + '\n');
    emit({ t: 'start', block, session: entry.session, cwd: 'the RunPod pod' });
    if (entry.edited) emit({ t: 'out', s: 'Running your saved (edited) version of this step.', e: false });
    const sh = shell(String(entry.session ?? 1)), seen = [], began = Date.now();
    const out = (raw, stream, replace) => { const line = raw.replace(/\u001b\[[0-9;]*[A-Za-z]/g, ''); // no terminal colour codes
    if (!replace) { seen.push(line); if (seen.length > 400) seen.shift(); } emit({ t: 'out', s: line, e: stream === 'err', r: !!replace }); };
    let result;
    const prep = prepareScript(entry.lesson), key = `${pod.id}:${entry.lesson}`;
    if (prep && !prepared.has(key)) {
      emit({ t: 'out', s: 'Preparing the pod with what this module needs (only what is missing is installed)...', e: false });
      const pr = await sh.run(prep, out, { timeoutMs: 1800000 });
      seen.length = 0;
      if (pr.code !== 0) { emit({ t: 'out', s: 'Preparing the pod failed. Run the step again; the preparation goes on where it stopped.', e: true }); result = pr; }
      else { prepared.add(key); emit({ t: 'out', s: 'The pod is ready. Running your step now.', e: false }); }
    }
    result = result || await sh.run(entry.script, out, { timeoutMs: (entry.timeoutSec || 600) * 1000 });
    const ev = loadEvidence(); ev[block] = { ...(entry.edited ? { edited: true } : {}), code: result.code, at: new Date().toISOString(), text: seen.join('\n').slice(-24000) }; saveEvidence(ev);
    note(LOCAL, { kind: 'step', group: entry.lesson, place: 'RunPod', podId: pod.id, block, seconds: (Date.now() - began) / 1000, ok: result.code === 0 });
    emit({ t: 'end', code: result.code, ms: result.ms });
    return res.end();
  }
  if (url === '/api/ran' && req.method === 'POST') {
    const { blocks } = await readBody(req); const ev = loadEvidence();
    return send(res, 200, Object.fromEntries((Array.isArray(blocks) ? blocks : []).map((b) => [String(b), !!ev[b] && ev[b].code === 0])));
  }
  if (url === '/api/evidence' && req.method === 'POST') {
    const { lesson } = await readBody(req);
    const rules = loadRuns()[`__evidence:${lesson}`] || [];
    const ev = loadEvidence();
    return send(res, 200, rules.map((r) => {
      if (!r.block) return { manual: true };
      const e = ev[r.block];
      if (!e) return { ok: false, why: 'Run that step here first.' };
      if (r.codeZero && e.code !== 0) return { ok: false, why: 'The step ran but reported a problem.' };
      const missing = (r.contains || []).filter((c) => !e.text.includes(c));
      return missing.length ? { ok: false, why: `The output does not show "${missing[0]}".` } : { ok: true, at: e.at };
    }));
  }
  return send(res, 404, { error: 'unknown call' });
}

setInterval(() => { if (runpod.view().pod) runpod.refresh().catch(() => {}); }, 60000).unref();

function listen(port, attempt = 0) {
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    (p.startsWith('/api/') ? api(req, res, server.address().port) : Promise.resolve(staticFile(req, res, server.address().port)))
      .catch((e) => { try { send(res, 500, { error: String(e.message || e) }); } catch { /* connection gone */ } });
  });
  server.on('error', (e) => { if (e.code === 'EADDRINUSE' && attempt < 50) listen(port + 1, attempt + 1); else { console.error(`helper: ${e.message}`); process.exit(1); } });
  server.listen(port, '127.0.0.1', () => {
    // every pod on the account, noted and said even when no page is open, so a forgotten one is not left billing unseen
    const look = () => runpod.account().then((pods) => { for (const p of pods) console.log(`RunPod pod running: ${p.name}, started by ${p.startedBy}, $${p.perHr.toFixed(2)} an hour, for ${Math.round((Date.now() - p.since) / 60000)} min`); }).catch(() => {});
    look(); setInterval(look, 300000).unref();
    const url = `http://127.0.0.1:${server.address().port}/`;
    fs.writeFileSync(path.join(LOCAL, 'helper.json'), JSON.stringify({ url, pid: process.pid, started: new Date().toISOString() }));
    console.log(`workshop-helper ready: ${url}index.html   (workspace ${WORKSPACE})`);
  });
  const stop = () => { drop(); server.close(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}

listen(START_PORT);

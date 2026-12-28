#!/usr/bin/env node
// build.mjs: builds the lesson pages of one workshop pack (lessons.json, about.json, event.json, enhance/*.json).
//
//   node build.mjs              build artifact/site/*.html from the workshop repo (artifact/source) and artifact/enhance/*.json, then verify
//   node build.mjs --verify     the same, and print every check
//   node build.mjs --stamp      record, in each enhancement file, the hash of the source section it was written against
//
// What it guarantees (and verifies on every run):
//   1. VERBATIM. The workshop repo's text is never edited: a lesson's sections are an exact partition of the source file (their
//      concatenation is the file), each page carries each section's raw text, and every fenced code block shown (and copied by the
//      Copy button) equals the source's, character for character.
//   2. COVERAGE. Every source section has an enhancement entry (or an explicit "skip": true); an entry for a section that is gone is an error.
//   3. DRIFT. An enhancement written against another version of its section (sourceHash) is flagged, never silently kept.
// Enhancements (predict, explain, watch out, checks, recap) live in separate JSON files, so pulling a newer workshop repo and
// rebuilding loses none of them.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { MODELS, chosenModel, smallModel } from '../tools/models.mjs';
import { Marked } from 'marked';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARGS = process.argv.slice(2);
const STAMP = ARGS.includes('--stamp');
const VERBOSE = ARGS.includes('--verify');
// NVL_SITE lets a test build write somewhere else (several people can build at once without touching the real site).
const SITE = process.env.NVL_SITE ? path.resolve(process.env.NVL_SITE) : path.resolve(HERE, '../site');
const errors = [];
const warnings = [];
const checks = [];

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const hash = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 12);
const check = (ok, what, detail = '') => { checks.push({ ok, what, detail }); if (!ok) errors.push(detail ? `${what}: ${detail}` : what); };

function readText(file) {
  // Line endings are folded to LF and a byte order mark dropped: the only normalisation, applied to the source before everything else.
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

function slugOf(title) {
  return title.replace(/`/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-');
}

// ---------- the source file as sections ----------
/** Opens a fence? A backtick fence may not have a backtick later on its line (```code``` on one line is an inline span, not a fence): CommonMark. */
function opensFence(line, re) {
  const m = re.exec(line);
  return m && !(m[m.length - 1][0] === '`' && line.slice(m[0].length).includes('`')) ? m : null;
}

/** The lines of a fenced code block, with the fence markers: [{open, close}] line indexes, so a `# comment` inside a fence is no heading. */
function fenceMap(lines) {
  const inside = new Array(lines.length).fill(false);
  let marker = null;
  for (let i = 0; i < lines.length; i++) {
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(lines[i]);
    if (marker === null) {
      if (opensFence(lines[i], /^ {0,3}(`{3,}|~{3,})/)) { marker = { ch: m[1][0], len: m[1].length }; inside[i] = true; }
    } else {
      inside[i] = true;
      if (m && m[1][0] === marker.ch && m[1].length >= marker.len && lines[i].trim() === m[1]) marker = null;
    }
  }
  return inside;
}

/** Splits at every level 1 and 2 heading outside a fence. The sections partition the text: their concatenation is the text. */
function splitSections(text) {
  const lines = text.split('\n');
  const inside = fenceMap(lines);
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    const m = !inside[i] && /^(#{1,2})\s+(.+?)\s*#*\s*$/.exec(lines[i]);
    if (m) starts.push({ line: i, level: m[1].length, title: m[2].trim() });
  }
  if (starts.length === 0 || starts[0].line > 0) starts.unshift({ line: 0, level: 0, title: 'Introduction' });
  const offsets = [];
  let at = 0;
  for (const l of lines) { offsets.push(at); at += l.length + 1; }
  const used = new Map();
  return starts.map((s, i) => {
    const endLine = i + 1 < starts.length ? starts[i + 1].line : lines.length;
    const raw = text.slice(offsets[s.line], i + 1 < starts.length ? offsets[starts[i + 1].line] : text.length);
    let id = slugOf(s.title) || 'section';
    const seen = used.get(id) ?? 0;
    used.set(id, seen + 1);
    if (seen > 0) id = `${id}-${seen}`;
    return { id, title: s.title.replace(/`/g, ''), level: s.level, raw, firstLine: s.line + 1, lastLine: Math.max(s.line + 1, endLine), hash: hash(raw) };
  });
}

/** The fenced code blocks of a text, in order: what a reader copies. Indentation of the fence is removed from its lines, as markdown does. */
function fencedBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  let marker = null, cur = null;
  for (let i = 0; i < lines.length; i++) {
    const m = /^( {0,3})(`{3,}|~{3,})/.exec(lines[i]);
    if (marker === null) {
      if (opensFence(lines[i], /^( {0,3})(`{3,}|~{3,})/)) { marker = { ch: m[2][0], len: m[2].length, indent: m[1].length }; cur = []; }
    } else if (m && m[2][0] === marker.ch && m[2].length >= marker.len && lines[i].trim() === m[2]) {
      blocks.push(cur.join('\n'));
      marker = null;
    } else {
      cur.push(lines[i].replace(new RegExp(`^ {0,${marker.indent}}`), ''));
    }
  }
  return blocks;
}

// ---------- rendering ----------
function makeMarked(ctx) {
  const m = new Marked({ gfm: true, breaks: false });
  m.use({
    renderer: {
      code({ text, lang }) {
        ctx.n += 1;
        const id = `${ctx.prefix}${ctx.n}`;
        return codeHtml(id, text, (lang || '').split(/\s+/)[0]) + runbarHtml(id, text, ctx);
      },
      link({ href, title, tokens }) {
        const url = fixHref(href, ctx);
        const external = /^https?:/i.test(url);
        return `<a href="${esc(url)}"${title ? ` title="${esc(title)}"` : ''}${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${this.parser.parseInline(tokens)}</a>`;
      },
      image({ href, title, text }) {
        const url = fixHref(href, ctx, true);
        return `<img src="${esc(url)}" alt="${esc(text)}"${title ? ` title="${esc(title)}"` : ''} loading="lazy">`;
      },
    },
  });
  return m;
}

/** A relative link in the workshop repo's text points into that repo: it is made absolute at the pinned commit. */
function fixHref(href, ctx, asImage = false) {
  if (!href || /^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(href)) return href;
  const rel = path.posix.normalize(path.posix.join(path.posix.dirname(ctx.file), decodeURI(href)));
  const encoded = rel.split('/').map(encodeURIComponent).join('/');
  return `https://github.com/${ctx.repo}/blob/${ctx.commit}/${encoded}${asImage ? '?raw=true' : ''}`;
}

const SHELLS = new Set(['powershell', 'pwsh', 'ps1', 'bash', 'sh', 'shell', 'cmd', 'bat', 'console', 'zsh', 'yaml', 'yml', 'json', 'dockerfile', 'env']);

function codeHtml(id, text, lang) {
  const isCommand = SHELLS.has(lang.toLowerCase());
  const fills = isCommand ? [...new Set(text.match(/<[A-Za-z][A-Za-z0-9 _-]*>/g) || [])] : [];
  const label = isCommand ? lang : (lang && lang !== 'text' ? lang : 'output / diagram');
  return `<figure class="code${isCommand ? ' cmd' : ''}" data-code-id="${esc(id)}">
<figcaption><span class="lang">${esc(label)}</span>${fills.length ? `<span class="fill" title="Replace these before you run it">fill in: ${fills.map(esc).join(', ')}</span>` : ''}<button type="button" class="copy" data-copy="${esc(id)}">Copy</button></figcaption>
<pre><code>${esc(text)}</code></pre>
</figure>`;
}

// ---------- running a block on this PC ----------
// A block runs only if the enhancement file says so, and what runs is the workshop's text with the SAME changes shown to the learner:
// `rules` (an exact find/replace, each must match once: when the workshop text changes and a rule no longer matches, the build
// fails instead of running something else), a working folder (`cwd`) and a `prefix`. {{LAB}} is the workspace's lab folder: nothing
// goes on the Desktop. The composed script goes to runs.json, which only the helper reads; the page only ever names a block id.
function composeScript(cfg, text, id, ctx) {
  let s = text;
  for (const rule of cfg.rules || []) {
    const n = s.split(rule.find).length - 1;
    check(n === 1, `${ctx.lesson}: rule for ${id} matches the workshop text exactly once`, `found ${n} times: ${String(rule.find).slice(0, 70)}`);
    if (n === 1) s = s.replace(rule.find, () => rule.replace);
  }
  const head = [];
  if (cfg.cwd && cfg.where !== 'server') head.push(`Set-Location -LiteralPath "${cfg.cwd}"`);
  for (const p of [].concat(cfg.prefix || [])) head.push(p);
  return head.length ? `${head.join('\n')}\n${s}` : s;
}

function runbarHtml(id, text, ctx) {
  const cfg = ctx.blocks?.[id];
  if (!cfg) return '';
  const note = cfg.note ? `<span class="runnote">${esc(cfg.note)}</span>` : '';
  const script = composeScript(cfg, text, id, ctx);
  if (cfg.copyOnly) return runbarMarkup(id, script, cfg, `<span class="runnote"><strong>Run it yourself:</strong> ${esc(cfg.copyOnly)}</span>${note}`, false);
  if (cfg.background) {
    ctx.runs[id] = { lesson: ctx.lesson, background: true, name: cfg.name || id, readyPort: cfg.readyPort || 0, readyUrl: cfg.readyUrl || '', script, requires: cfg.requires || [] };
    return bgbarMarkup(id, script, cfg, note);
  }
  ctx.runs[id] = { lesson: ctx.lesson, session: cfg.session ?? 1, script, requires: cfg.requires || [], timeoutSec: cfg.timeoutSec || 600, long: !!cfg.long, ...(cfg.where === 'server' ? { where: 'server' } : {}) };
  return runbarMarkup(id, script, cfg, note);
}

/** A program the step starts and leaves running (a server): Start and Stop buttons, its state and the tail of its log. */
function bgbarMarkup(id, script, cfg, note) {
  return `<div class="runbar bgbar" data-bg="${esc(id)}" data-name="${esc(cfg.name || id)}" data-port="${cfg.readyPort || ''}">
<button type="button" class="btn bgstart" hidden>Start it on this PC</button><button type="button" class="btn danger bgstop" hidden disabled>Stop it</button><button type="button" class="btn ghost copyws" hidden>Copy for this workspace</button><span class="bgstate runnote"></span>${note}
<details class="preview"><summary>What will run</summary><pre><code class="script">${esc(script)}</code></pre></details>
<div class="out" hidden><div class="out-h"></div><pre></pre></div></div>`;
}

/** The completion list that ticks itself: each item is tied to a step that can run, and to what its output must show. */
function evidenceHtml(rules, lesson, runs, secId) {
  const key = lesson.evidenceUsed ? `${lesson.id}:${secId}` : lesson.id; lesson.evidenceUsed = true;
  runs[`__evidence:${key}`] = rules.map((r) => ({ label: r.label, block: r.block || '', contains: r.contains || [], codeZero: !!r.codeZero }));
  const items = rules.map((r, i) => `<li data-ev="${i}" data-manual="${r.block ? 0 : 1}"><span class="ic">&middot;</span> <span class="evl">${esc(r.label)}</span> <span class="evs"></span> <label class="evm"><input type="checkbox"> I saw it</label></li>`).join('');
  return `<div class="box evidence" data-evidence="${esc(key)}"><div class="box-h">Check what you have done</div>
<p class="about">With the workshop skill running, each item ticks itself when the step it comes from has run on this PC and its output shows it. Tick the box yourself for anything you saw on your own screen.</p><ul class="ev">${items}</ul><button type="button" class="btn evcheck" hidden>Check now</button></div>`;
}

function runbarMarkup(id, script, cfg, note, runnable = true) {
  return `<div class="runbar${runnable ? '' : ' copy-only'}" data-run="${esc(id)}" data-session="${cfg.session ?? 1}">
${runnable ? '<button type="button" class="btn run" hidden>Run on this PC</button>' : ''}<button type="button" class="btn ghost copyws" hidden>Copy for this workspace</button>${note}
<details class="preview"><summary>What will run</summary><pre><code class="script">${esc(script)}</code></pre></details>
<div class="out" hidden><div class="out-h"></div><pre></pre></div></div>`;
}

/** A step the workshop describes in words ("download and extract ...") as a command, made by us: its source URLs must still be in the workshop text. */
function actionHtml(sec, a, i, ctx, enhFile) {
  const id = `${sec.id}.a${i + 1}`;
  for (const url of a.sourceUrls || []) check(sec.raw.includes(url), `${ctx.lesson}: action ${id} uses a link that is in the workshop text`, url);
  const script = composeScript({ cwd: a.cwd, prefix: a.prefix }, a.script, id, ctx);
  if (a.copyOnly) return `<div class="box action"><div class="box-h">Try it yourself</div><p><strong>${esc(a.title)}</strong></p>${a.about ? `<p class="about">${esc(a.about)}</p>` : ''}${runbarMarkup(id, script, a, `<span class="runnote"><strong>Run it yourself:</strong> ${esc(a.copyOnly)}</span>`, false)}</div>`;
  ctx.runs[id] = { lesson: ctx.lesson, session: a.session ?? 1, script, requires: a.requires || [], timeoutSec: a.timeoutSec || 900, long: !!a.long };
  return `<div class="box action"><div class="box-h">Do it for me</div><p><strong>${esc(a.title)}</strong></p>${a.about ? `<p class="about">${esc(a.about)}</p>` : ''}${runbarMarkup(id, script, a, '')}</div>`;
}

function renderMd(md, ctx) {
  return makeMarked(ctx).parse(md);
}

function sectionHtml(sec, index, total, enh, lesson, src, enhFile, runs) {
  const ctx = { n: 0, prefix: `${sec.id}.c`, file: lesson.file, repo: src.repo, commit: src.commit, lesson: lesson.id, blocks: enhFile.blocks || {}, runs };
  const body = renderMd(sec.raw, ctx);
  const ectx = { n: 0, prefix: `${sec.id}.e`, file: lesson.file, repo: src.repo, commit: src.commit };
  const parts = [];
  parts.push(`<header class="sec-h"><span class="kicker">${(() => { const m = /^([A-Z]?\d+)\.\s/.exec(sec.title || ''), gi = lesson.groupInfo && lesson.groupInfo[sec.id]; return m ? `Step ${gi ? gi.ordinal : m[1]}${(gi ? gi.total : lesson.stepTotal) ? ` of ${gi ? gi.total : lesson.stepTotal}` : ''}` : (index === 0 ? 'Introduction' : 'Summary'); })()}</span><label class="done"><input type="checkbox" data-done="${esc(sec.id)}"> I have done this</label></header>`);
  if (enh?.predict) {
    parts.push(`<div class="box predict" data-predict="${esc(sec.id)}"><div class="box-h">Predict first</div><p>${esc(enh.predict.q)}</p>
<textarea rows="2" placeholder="Your guess (kept on this computer)"></textarea>
<button type="button" class="btn reveal">Show what to expect</button><div class="expect" hidden>${renderMd(enh.predict.expect, ectx)}</div></div>`);
  }
  const where = `${esc(path.posix.basename(lesson.file))} lines ${sec.firstLine}-${sec.lastLine}`;
  const link = src.repo && src.public ? `https://github.com/${src.repo}/blob/${src.commit}/${lesson.file.split('/').map(encodeURIComponent).join('/')}#L${sec.firstLine}-L${sec.lastLine}` : '';
  parts.push(`<!--src--><div class="src"><div class="src-h"><span>${esc(index.sourceLabel || 'Lesson text')}</span>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${where}</a>` : ''}</div>
<div class="md">${body}</div><template class="srcraw" data-section="${esc(sec.id)}">${esc(sec.raw)}</template></div><!--/src-->`);
  (enh?.actions || []).forEach((a, i) => parts.push(actionHtml(sec, a, i, ctx, enhFile)));
  for (const w of enh?.watch || []) parts.push(`<div class="box watch"><div class="box-h">Watch out</div>${renderMd(w, ectx)}</div>`);
  if (enh?.explain) parts.push(`<div class="box explain"><div class="box-h">In plain words</div>${renderMd(enh.explain, ectx)}</div>`);
  if (enh?.evidence) parts.push(evidenceHtml(enh.evidence, lesson, runs, sec.id));
  if (enh?.checks?.length) parts.push(checksHtml(enh.checks, sec.id, 'Check yourself'));
  return `<section class="sec" id="${esc(sec.id)}" data-sec="${esc(sec.id)}"${lesson.groupInfo && lesson.groupInfo[sec.id] ? ` data-group="${esc(lesson.groupInfo[sec.id].id)}"` : ''}>\n${parts.join('\n')}\n</section>`;
}

function checksHtml(list, scope, heading) {
  const items = list.map((c, i) => {
    const id = `${scope}.q${i + 1}`;
    return `<div class="q" data-q="${esc(id)}" data-answer="${c.answer}"><p class="qt">${esc(c.q)}</p>
${c.choices.map((ch, k) => `<label class="choice"><input type="radio" name="${esc(id)}" value="${k}"> <span>${esc(ch)}</span></label>`).join('\n')}
<button type="button" class="btn check">Check</button><div class="why" hidden>${esc(c.why)}</div></div>`;
  });
  return `<div class="box checks"><div class="box-h">${esc(heading)}</div>${items.join('\n')}</div>`;
}

// ---------- page ----------
/** The box at the top of a lesson: the rented pod it runs on. client.js fills it in; the classes are arshu-local-ai's. */
function podBox(lesson) {
  const two = lesson.pod === 'multi';
  return `<div class="ui mactarget podtarget">
<h2 class="ui-title">The pod for this lesson</h2>
<p class="ui-sub">The steps run on a rented RunPod pod with ${two ? 'two GPUs' : 'one GPU'}. Which pod is rented, and the model, are set on <a href="setup.html#pods">Get set up</a>.</p>
<div class="podnew"><p class="podplan"></p>
<p class="ui-sub">Choose another pod on <a href="setup.html#pods">Get set up</a>.</p>
<div class="actions"><button type="button" class="btn alt podprices" disabled>Look again</button><button type="button" class="btn podstart" disabled>Start a pod</button></div></div>
<div class="podlive" hidden><p class="podsays"></p><div class="actions"><button type="button" class="btn danger podremove">Remove the pod</button></div></div>
<p class="ui-sub podothers" hidden></p>
<p class="macstate podstate" role="status">Renting and running work only with the workshop skill running.</p></div>`;
}

function lessonPage(lesson, sections, enhFile, src, css, js, index, runs) {
  const total = sections.length;
  const groups = enhFile.groups && enhFile.groups.length ? enhFile.groups : null;
  lesson.groupInfo = {};
  for (const g of groups || []) {
    const nums = g.sections.filter((id) => /^[A-Z]?\d+\.\s/.test(sections.find((s) => s.id === id)?.title || ''));
    for (const id of g.sections) lesson.groupInfo[id] = { id: g.id, ordinal: nums.indexOf(id) + 1, total: nums.length };
  }
  const navLi = (s) => `<li><a href="#${esc(s.id)}" data-nav="${esc(s.id)}"><input type="checkbox" tabindex="-1" disabled data-mirror="${esc(s.id)}"> ${esc(s.title)}</a></li>`;
  const side = groups
    ? sections.filter((s) => !lesson.groupInfo[s.id]).map(navLi).join('\n') + groups.map((g) => `<li class="grp" data-grp="${esc(g.id)}"><button type="button" class="grp-h" aria-expanded="false">${esc(g.title)}</button><ol class="grp-l">${g.sections.map((id) => sections.find((s) => s.id === id)).filter(Boolean).map(navLi).join('\n')}${g.recap && enhFile.recap ? '<li><a href="#recap" data-nav="recap">Recap</a></li>' : ''}</ol></li>`).join('\n')
    : sections.map(navLi).join('\n');
  const recapGroup = groups && groups.find((g) => g.recap);
  const tabsHtml = groups ? `<div class="grptabs" role="tablist" aria-label="Parts of this lesson">${groups.map((g) => `<button type="button" role="tab" class="grptab" data-tab="${esc(g.id)}"${g.needs ? ` data-needs="${esc(JSON.stringify(g.needs))}"` : ''}${g.hint ? ` data-hint="${esc(g.hint)}"` : ''}>${esc(g.title)}</button>`).join('')}</div><div class="grpnote" id="grpnote" hidden></div>` : '';
  lesson.stepTotal = sections.filter((s) => /^\d+\.\s/.test(s.title || '')).length;
  const body = sections.map((s, i) => sectionHtml(s, i, total, enhFile.sections?.[s.id], lesson, src, enhFile, runs)).join('\n');
  const recap = enhFile.recap ? `<section class="sec recap" id="recap"${recapGroup ? ` data-group="${esc(recapGroup.id)}"` : ''}><header class="sec-h"><span class="kicker">Wrap-up</span></header>
${checksHtml(enhFile.recap.questions, 'recap', 'Recap: five questions')}
${enhFile.recap.reflect ? `<div class="box predict"><div class="box-h">Reflect</div><p>${esc(enhFile.recap.reflect)}</p><textarea rows="3" data-reflect="recap" placeholder="Kept on this computer"></textarea></div>` : ''}</section>` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(lesson.title)} | ${esc(index.title)}</title><link rel="icon" href="data:,"><style>${css}</style></head>
<body class="lesson" data-lesson="${esc(lesson.id)}" data-role="${lesson.pod}">${offlineHtml()}
<header class="topnav"><span class="brand">${esc(index.title)}</span><nav>${navHtml('lessons.html')}</nav></header>
<div class="bars" id="bars"><div class="podbar" id="podbar" hidden></div></div>
<div class="shell">
<nav class="side" aria-label="Sections"><a class="home" href="lessons.html">All lessons</a><div class="side-t">${esc(lesson.short)}</div>
<div class="bar"><div class="bar-i" id="bar"></div></div><div class="bar-t" id="bar-t"></div>
<ol>${side}${groups ? '' : '<li><a href="#recap" data-nav="recap">Recap</a></li>'}</ol><button type="button" class="btn ghost" id="reset">Reset my progress</button></nav>
<main>
<header class="top"><p class="eyebrow">${esc(index.eyebrow || index.title)}</p><h1>${esc(lesson.title)}</h1>
<p class="meta"><span>Runs on: ${esc(lesson.runsOn)}</span><span>About ${lesson.minutes} minutes${lesson.minutesNote && lesson.minutesNote !== 'estimate' ? ` (${esc(lesson.minutesNote)})` : ''}</span><span>Outcome: ${esc(lesson.outcome)}</span></p>
<div class="banner" id="helper-banner">Lesson text. Run buttons appear when the workshop helper is running on your PC.</div></header>
${podBox(lesson)}
${tabsHtml}
${body}
${recap}
${lesson.podAfter ? `<section class="sec podend" id="podend" hidden><header class="sec-h"><span class="kicker">When you finish</span></header><div class="box"><div class="box-h">Remove the rented pod</div><p>${esc(lesson.podAfter)}</p><p>A pod costs money for as long as it exists, and what you installed on it is lost when it is removed.</p><div class="row"><button type="button" class="btn" id="podend-remove">Remove the pod now</button> <button type="button" class="btn alt" id="podend-keep">Keep it for now</button></div><p class="meta" id="podend-msg"></p></div></section>` : ''}
<footer class="foot">${esc(index.footer || '')}${src.public && src.repo ? ` Source: <a href="https://github.com/${esc(src.repo)}/tree/${esc(src.commit)}" target="_blank" rel="noopener noreferrer">${esc(src.repo)}</a> at commit <code>${esc(src.commit.slice(0, 7))}</code>.` : ''}</footer>
</main></div>
<script>${js}</script><script>${POD_BAR_JS}</script><script>${fs.readFileSync(path.join(HERE, 'edit.js'), 'utf8')}</script><script>${fs.readFileSync(path.join(HERE, 'groups.js'), 'utf8')}</script></body></html>`;
}

// ---------- the intro (home) and setup pages: they read about.json, nothing is guessed ----------
const list = (items) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;

const POD_BAR_JS = [
  '(() => { const H = window.__HELPER; if (!H) return; const hd = { "x-helper-token": H.token };\n const esc = (x) => String(x).replace(/[&<>"]/g, "");',
  'function setStick() { const nav = document.querySelector(".topnav"), bars = document.getElementById("bars"); document.documentElement.style.setProperty("--stick", ((nav ? nav.offsetHeight : 0) + (bars ? bars.offsetHeight : 0)) + "px"); }',
  'window.addEventListener("resize", setStick); setStick();',
  'const pod = document.getElementById("podbar");',
  'async function pollPod() { if (!pod) return; let v = {}; try { v = await (await fetch("/api/runpod", { headers: hd })).json(); } catch (e) { return; }',
  '  let a = {}; try { if (v.source) a = await (await fetch("/api/runpod/account", { headers: hd })).json(); } catch (e) { a = {}; }',
  '  const others = (a.pods || []).filter((o) => !v.pod || o.id !== v.pod.id).map((o) => "Also running: " + o.name + ", started by " + o.startedBy + ", $" + o.perHr.toFixed(2) + " an hour, running " + Math.round((Date.now() - o.since) / 60000) + " min" + (Date.now() - o.since > 3600000 ? " (over an hour: is it still needed?)" : "") + ". ").join("");',
  '  if (!v.pod) { pod.hidden = !others; pod.textContent = others; setStick(); return; }',
  '  pod.hidden = false; pod.textContent = "A RunPod pod is rented by Edge AI Learning: " + v.pod.gpu + ", $" + v.pod.perHr.toFixed(2) + " an hour. It is removed at " + new Date(v.pod.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + " at the latest. " + others;',
  '  const x = document.createElement("button"); x.type = "button"; x.className = "btn danger"; x.textContent = "Remove the pod"; x.addEventListener("click", async () => { x.disabled = true; await fetch("/api/runpod/remove", { method: "POST", headers: hd }); await pollPod(); document.dispatchEvent(new Event("isw:pod")); }); pod.appendChild(x);',
  '  setStick();',
  '}',
  'pollPod(); setInterval(pollPod, 15000); document.addEventListener("isw:podnew", pollPod);',
  '})();',
].join('\n');

const CLEAR_JS = [
  '(() => { const H = window.__HELPER; if (!H) return; const hd = { "x-helper-token": H.token };',
  'for (const b of document.querySelectorAll("button[data-clear]")) { const name = b.dataset.label, url = "/api/" + b.dataset.clear, note = document.createElement("p"); note.className = "rec-line"; b.after(note); b.hidden = false; let size = 0, until = 0;',
  '  const label = () => { b.textContent = name + (size ? " (" + (size >= 1e9 ? (size / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(size / 1e6)) + " MB") + ")" : "") + (Date.now() < until ? "?" : ""); b.disabled = !size; };',
  '  const poll = async () => { try { size = (await (await fetch(url, { headers: hd })).json()).size; label(); } catch (e) {} };',
  '  b.addEventListener("click", async () => { if (Date.now() >= until) { until = Date.now() + 3000; label(); setTimeout(label, 3050); return; }',
  '    until = 0; b.disabled = true; const r = await fetch(url, { method: "POST", headers: hd }), j = await r.json(); note.textContent = r.ok ? name + ": done." : j.error; poll(); });',
  '  poll(); setInterval(poll, 5000); }',
  '})();',
].join('\n');

const NAV_LINKS = [['index.html', 'Introduction'], ['setup.html', 'Get set up'], ['walk.html', 'Walkthrough'], ['lessons.html', 'Lessons'], ['analysis.html', 'Analysis']];
const navHtml = (active) => NAV_LINKS.map(([h, t]) => `<a href="${h}"${h === active ? ' class="on"' : ''}>${t}</a>`).join('');
function chrome(title, index, css, body, active, extraScript = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} | ${esc(index.title)}</title><link rel="icon" href="data:,"><style>${css}</style></head>
<body class="menu">${offlineHtml()}<header class="topnav"><span class="brand">${esc(index.title)}</span><nav>${navHtml(active)}</nav></header>
<div class="bars" id="bars"><div class="podbar" id="podbar" hidden></div></div>
<div class="modebar" id="modebar">Workshop pages. Setting up and the Run buttons need the workshop helper running on your PC.</div>
<main class="wrap">${body}</main>
<script>${POD_BAR_JS}</script>
<script>(() => { const bar = document.getElementById('modebar'), H = window.__HELPER; if (H && !H.offline) { bar.className = 'modebar local'; bar.innerHTML = '<strong>Workshop skill running on this PC.</strong> Setting up and running the lesson steps are switched on.'; } else { bar.className = 'modebar online'; bar.innerHTML = '<strong>Reading online: simulated.</strong> These are the skill’s own pages. Run replays what a recorded run printed: nothing runs on any computer, and nothing is saved, configured or rented. To run the steps on a rented GPU and see your own results, follow <a href="setup.html">Get set up</a>.'; } for (const b of document.querySelectorAll('button.copy')) b.addEventListener('click', async () => { const t = b.closest('figure').querySelector('code').textContent; try { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; } catch { b.textContent = 'Select and copy'; } setTimeout(() => { b.textContent = 'Copy'; }, 1500); }); })();</script><script>${fs.readFileSync(path.join(HERE, 'edit.js'), 'utf8')}</script>${extraScript ? `<script>${extraScript}</script>` : ''}</body></html>`;
}

function personLine(p) {
  const who = p.profileUrl ? `<a href="${esc(p.profileUrl)}" target="_blank" rel="noopener noreferrer">${esc(p.name)}</a>` : esc(p.name);
  const more = [p.role, p.organisation].filter(Boolean).map(esc).join(', ');
  return more ? `${who} (${more})` : who;
}

function introPage(about, index, css) {
  const w = about.workshop, o = about.owner, ev = about.event;
  const modeLabel = { online: 'Online, self-paced', 'in-person': 'In person', hybrid: 'In person, with an online option' }[ev.mode] || ev.mode;
  const when = [ev.date, ev.time].filter(Boolean).join(', ');
  const prep = ev.preparation?.length ? ev.preparation : about.preparation;
  const link = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`;
  const facts = [
    `<strong>Format:</strong> ${esc(modeLabel)}`,
    when && `<strong>When:</strong> ${esc(when)}`,
    ev.venue && `<strong>Where:</strong> ${esc(ev.venue)}`,
    ev.conductors?.length && `<strong>${ev.mode === 'online' ? 'Guided by' : 'Conducted by'}:</strong> ${ev.conductors.map(personLine).join('; ')}`,
    ev.contact && `<strong>Contact:</strong> ${esc(ev.contact)}`,
    ev.registrationUrl && `<strong>Register:</strong> ${link(ev.registrationUrl, ev.registrationUrl)}`,
    o.name && `<strong>${esc(o.role || 'Author')}:</strong> ${personLine(o)}${o.github ? `, GitHub ${link(o.profileUrl, '@' + o.github)}` : ''}`,
    w.repoUrl && `<strong>${esc(w.repoLabel || 'Material')}:</strong> ${link(w.repoUrl, w.sourceRepo)}${w.repoNote ? ` (${esc(w.repoNote)})` : ''}`,
  ].filter(Boolean);
  const history = ev.previous?.length ? `<h2>Earlier sessions</h2>${list(ev.previous.map((p) => [p.date, p.time, p.venue, p.format].filter(Boolean).map(esc).join(', ')))}` : '';
  const hero = ev.mode === 'online' ? about.edition.text : [ev.kind, when && `${when}.`, ev.venue && `${ev.venue}.`].filter(Boolean).join(' ');
  const body = `
${about.status === 'draft' ? `<div class="draftnote"><strong>Draft.</strong> ${esc(about.statusText)}</div>` : ''}
<p class="eyebrow">${esc(ev.mode === 'online' ? about.edition.title : modeLabel)}</p>
<h1>${esc(ev.title || w.title)}</h1>
<p class="lead">${esc(w.title)}: ${esc(w.subtitle)}</p>
<div class="hero good"><p>${esc(hero)}</p></div>
${ev.notes?.length ? list(ev.notes.map(esc)) : ''}

<h2>What you will do</h2>
<p>${esc(about.overview.text)}${ev.mode === 'online' ? '' : ` ${esc(about.edition.text)}`}</p>
${list((about.overview.modules || []).map((m) => `<strong>${esc(m.name)}</strong>: ${esc(m.text)}`))}

<h2>About this session and the workshop</h2>${list(facts)}
${about.branding?.text ? `<p class="meta"><span>${esc(about.branding.text)}</span></p>` : ''}
${history}

<h2>Before you start</h2>
${list(prep.map((p) => `<strong>${esc(p.title)}.</strong> ${esc(p.text)}`))}

<h2>Two ways to take it</h2>
<p>Read the lessons anywhere, or run them: each step then runs on a GPU pod you rent from RunPod.</p>
<div class="two">
<div class="card static"><h3>Read online</h3><p>Open the pages in any browser: they are the pages the skill serves, simulated. Read each lesson, predict, answer the check questions, and press <strong>Run</strong> to see what a recorded run printed. Nothing runs on any computer, nothing is rented, and nothing leaves your browser.</p></div>
<div class="card static"><h3>With the workshop skill</h3><p>Install the launcher and the skill (see <a href="setup.html">Get set up</a>). The same pages then open from your own PC: you choose the model and the pod on Get set up, rent the pod from the lesson, and get a <strong>Run</strong> button on each step. Your key and settings stay in the workspace folder.</p></div>
</div>

<div class="row"><a class="btn" href="setup.html">Get set up</a><a class="btn alt" href="lessons.html">Browse the lessons</a></div>
<p class="foot">${esc(about.legal || '')}</p>`;
  return chrome('Introduction', index, css, body, 'index.html');
}

function setupPage(about, index, css) {
  const L = about.launcher;
  const body = `
<p class="eyebrow">${esc(about.workshop.title)}</p><h1>Get set up</h1>
<p class="lead">Follow this once to run the lessons. You do not need it just to read them.</p>

<section id="canrun" class="ui" hidden><h2 class="ui-title">What you can run</h2>
<p class="ui-sub">Follows what is saved below.</p>
<ul class="rows canrun" style="margin-top:14px"></ul></section>
<section id="model" class="ui" hidden>
<h2 class="ui-title">Which model?</h2>
<p class="ui-sub">Used by every step that downloads or serves a model. The built-in ones are Qwen2.5 Instruct; you can add your own for a bigger GPU. A model is downloaded on the pod, the first time a step needs it.</p>
<div class="rows modellist" style="margin-top:14px"></div>
<div class="fields"><label class="field w6">Second, small model (Module 5)<select class="modelsmall"></select></label></div>
<form class="modeladd" autocomplete="off"><div class="fields"><label class="field">Add your own: a Hugging Face model name<input type="text" name="url" spellcheck="false" placeholder="owner/name"><small>One open model with .safetensors weights that vLLM can serve. Gated models need a sign-in and are not supported.</small></label></div>
<div class="actions"><button type="submit" class="btn alt">Add the model</button></div></form>
<p class="macstate modelstate" role="status"></p>
</section>
<section id="runpod" class="ui" hidden>
<h2 class="ui-title">RunPod</h2>
<p class="ui-sub">The lessons run on a rented GPU. RunPod bills for as long as a pod exists. Nothing is rented here: you start a pod from a lesson, after seeing its price.</p>
<p class="macstate rpstate" role="status"></p>
<form autocomplete="off"><div class="fields"><label class="field w6">API key<input type="password" name="apikey" autocomplete="new-password" placeholder="Leave empty to use RUNPOD_API_KEY"><small>An added key is kept in the .local folder of this workspace and never shown again.</small></label></div>
<div class="actions"><button type="submit" class="btn">Save and test</button><button type="button" class="btn alt rpforget" hidden>Forget the added key</button></div></form>
</section>
<section id="pods" class="ui" hidden>
<h2 class="ui-title">Which RunPod pod?</h2>
<p class="ui-sub">What Start a pod on a lesson rents. Nothing is rented on this page. If your pod's GPU is not free, or costs more than your limit, nothing is rented: it is never swapped for another.</p>
<span class="ui-label">Modules 1, 2, 3 and 5 (one GPU)</span><div class="rows podlist" data-role="single"></div>
<span class="ui-label">Module 4 (two GPUs)</span><div class="rows podlist" data-role="multi"></div>
<form class="podadd" autocomplete="off"><span class="ui-label">Add your own</span>
<div class="fields">
<label class="field w4">Name<input type="text" name="name" maxlength="40" spellcheck="false" placeholder="Big one"></label>
<label class="field w6">GPU, memory and price an hour<select name="gpu" disabled><option value="">Needs a RunPod key</option></select></label>
<label class="field w3">How many<select name="count"><option>1</option><option>2</option><option>4</option><option>8</option></select></label>
<label class="field w3">Remove it after<select name="minutes"><option value="30">30 minutes</option><option value="60" selected>60 minutes</option><option value="120">2 hours</option></select></label>
<label class="field w4">Most to pay an hour, $<input type="number" name="maxPerHr" min="0.05" max="200" step="0.01"></label>
</div>
<div class="actions"><button type="submit" class="btn alt">Add the pod</button></div></form>
<p class="macstate podsstate" role="status"></p>
</section>
<section id="ssh" class="ui" hidden>
<h2 class="ui-title">Computers over SSH</h2>
<p class="ui-sub">No lesson uses these yet: they are kept for the Intel steps. It needs Linux with its SSH server on.</p>
<span class="ui-label sshsaved">Saved</span><ul class="rows sshlist"></ul>
<form autocomplete="off">
<span class="ui-label">Add a computer</span>
<div class="seg" role="radiogroup" aria-label="How to connect">
<label><input type="radio" name="type" value="alias" checked><span>SSH alias</span></label>
<label><input type="radio" name="type" value="key"><span>Key file</span></label>
<label><input type="radio" name="type" value="password"><span>Password</span></label>
</div>
<div class="fields">
<label class="field w6" data-for="alias">Alias<input type="text" name="alias" spellcheck="false" placeholder="my-server"><small>A Host name from your SSH config.</small></label>
<label class="field w6" data-for="key password">Host or address<input type="text" name="host" spellcheck="false" placeholder="my-server.local"></label>
<label class="field w4" data-for="key password">User<input type="text" name="user" spellcheck="false"></label>
<label class="field w3" data-for="key password">Port<input type="number" name="port" value="22" min="1" max="65535"></label>
<label class="field" data-for="key">Key file<input type="text" name="keyPath" spellcheck="false" placeholder="~/.ssh/id_ed25519"><small>The private key, the file without .pub.</small></label>
<label class="field w6" data-for="password">Password<input type="password" name="password" autocomplete="new-password"><small>Used once to add a key to that computer (a line ending in edge-ai-learning in ~/.ssh/authorized_keys). Never saved.</small></label>
</div>
<div class="actions"><button type="submit" class="btn">Save and connect</button><button type="button" class="btn alt mactrust" hidden>Trust this computer and connect</button><a class="btn alt macnext" href="lessons.html" hidden>Lessons</a></div>
<p class="macstate" role="status"></p>
</form></section>

<h2>Before you start</h2>
${list(about.preparation.map((p) => `<strong>${esc(p.title)}.</strong> ${esc(p.text)}`))}

<h2>Start the workshop skill</h2>
<p>You need the .NET SDK 10 or later, Node.js 20 or newer, a Chromium browser and an AI assistant (Claude Code, Codex or pi). In the workshop folder:</p>
<figure class="code cmd"><figcaption><span class="lang">powershell</span><button type="button" class="copy">Copy</button></figcaption><pre><code>iwr ${esc(L.source)} -OutFile runArshuLauncher.cs
dotnet run runArshuLauncher.cs -- --newterminal --harness claude --skill ${esc(about.skillName)}</code></pre></figure>
<p>${about.published ? `The skill comes from <a href="${esc(about.skillRepo)}" target="_blank" rel="noopener noreferrer">the project's GitHub repository</a>.` : '<strong>The skill is not published yet</strong>: you receive its folder from the person who gave you this link.'}</p>
<div class="row"><a class="btn" href="lessons.html">Browse the lessons</a></div>`;
  return chrome('Get set up', index, css, body, 'setup.html', readText(path.join(HERE, 'sshconn.js')));
}

/** Analysis: the pods on the account, and the time and money the lessons used. Filled by build/usage.js from the helper.
 * This function is the same in Local AI Learning and Edge AI Learning: change both together. */
function analysisPage(about, index, css) {
  const table = (name, heads) => `<div class="restable" data-table="${name}"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody></tbody></table></div>`;
  const body = `
<p class="eyebrow">${esc(about.workshop.title)}</p>
<h1>Analysis</h1>
<p class="lead">The RunPod pods on your account now, and what the lessons used: pods, steps and connections to your own computers. The record is kept on this PC only.</p>
<div class="hero warn usageoffline"><p>This needs the workshop skill running on your PC. See <a href="setup.html">Get set up</a>.</p></div>
<div id="usage" hidden>
<section class="ui"><h2 class="ui-title">Pods on your RunPod account now</h2><p class="ui-sub accountsays">Looking.</p>
<div class="actions"><button type="button" class="btn alt podcheck">Check for pods now</button><span class="ui-sub podchecked" role="status"></span></div>
${table('account', ['Pod', 'Started by', 'GPU', 'An hour', 'Running since', 'Running for'])}
<p class="ui-sub">Look here before removing a pod anywhere else: another workshop may be using it. Each workshop removes only the pods it started. It is also checked every 30 seconds while this page is open, and every 5 minutes while the helper runs. A pod over an hour old is flagged; whether it is doing any work cannot be seen.</p></section>
<section class="ui"><h2 class="ui-title">Pod history</h2><p class="ui-sub usagetotal"></p>
${table('pods', ['Started', 'Pod', 'Started by', 'GPU', 'An hour', 'Time limit', 'Existed for', 'Estimated cost', 'Billed by RunPod', 'Steps run'])}
<p class="ui-sub">You pay for the time a pod exists, not for its time limit. Estimated cost is the hourly price times that time. Billed by RunPod is its own record, storage included: it is posted some time later and can still grow. "At most" means the pod was not seen being removed.</p></section>
<section class="ui"><h2 class="ui-title">Steps</h2><p class="ui-sub">Time the steps themselves ran. Only time on a pod has a price; the rest of a pod's time is waiting and reading, and it is billed too.</p>
${table('steps', ['Lesson or tab', 'Where', 'Steps run', 'Failed', 'Time running', 'Cost while running'])}</section>
<section class="ui"><h2 class="ui-title">Your computers over SSH</h2><p class="ui-sub">Connections made on Get set up. They have no hourly price.</p>
${table('ssh', ['Computer', 'Connections', 'Failed', 'Time connecting', 'Last'])}</section>
</div>`;
  return chrome('Analysis', index, css, body, 'analysis.html', readText(path.join(HERE, 'usage.js')));
}

/** The walkthrough's own page: two buttons that play the pages and check them. Nothing is rented or run on a pod. */
function walkPage(about, index, css) {
  const body = `
<p class="eyebrow">${esc(about.workshop.title)}</p>
<h1>Walkthrough</h1>
<p class="lead">Let the workshop play its own pages, check them and record them. It never starts a pod. It runs lesson steps only on a pod you already have running.</p>
<div class="hero warn walkoffline"><p>This needs the workshop skill running on your PC. See <a href="setup.html">Get set up</a>.</p></div>
<div id="la-rec" class="ui" hidden>
<h2 class="ui-title">Walk through and verify</h2>
<p class="ui-sub"><strong>Record Walkthrough</strong> records the introduction and Get set up. <strong>Record Verification</strong> also opens each lesson, predicts, shows a command and answers a question, and checks the helper's safety rules. <strong>With a pod running</strong>, it also runs every step of the modules that pod can take, which takes several minutes. Keep the browser window in view while it runs.</p>
<div class="actions"><button type="button" class="btn" id="la-walk" disabled>Record Walkthrough</button><button type="button" class="btn" id="la-record" disabled>Record Verification</button><a class="btn alt" href="/results/README.md" target="_blank">Results</a><button type="button" class="btn ghost" data-clear="recordings" data-label="Clear Recordings" hidden>Clear Recordings</button></div>
<p class="rec-line" role="status"></p></div>`;
  return chrome('Walkthrough', index, css, body, 'walk.html', readText(path.join(HERE, 'walk.js')) + '\n' + CLEAR_JS);
}

function lessonsPage(index, lessons, css) {
  const podNote = { single: 'Needs a rented pod with one GPU.', multi: 'Needs a rented pod with two GPUs.' };
  const cards = lessons.map((l) => `<a class="card" href="${esc(l.id)}.html"><h2>${esc(l.title)}</h2><p>${esc(l.outcome)}</p>
<p class="meta"><span>Runs on: ${esc(l.runsOn)}</span><span>About ${l.minutes} minutes${l.minutesNote && l.minutesNote !== 'estimate' ? ` (${esc(l.minutesNote)})` : ''}</span></p>${l.pod ? `<p class="meta"><span>${esc(podNote[l.pod])}</span></p>` : ''}<p class="prog" data-prog="${esc(l.id)}">Not started</p></a>`).join('\n');
  const body = `<p class="eyebrow">${esc(index.eyebrow || index.title)}</p><h1>Lessons</h1>
<p class="lead">Each lesson is written for this project, with a prediction before, plain-words explanations after, and questions to check yourself. The steps run on a rented RunPod pod: do <a href="setup.html">Get set up</a> first. A pod always shows its price and asks before it starts.</p>
<div class="cards">${cards}</div>`;
  const script = `(async () => { const H = window.__HELPER; if (!H) return;
try {
  const t = await (await fetch('/api/tabs', { headers: { 'x-helper-token': H.token } })).json();
  for (const a of document.querySelectorAll('a.card')) {
    const x = t.lessons.find((l) => l.id === a.getAttribute('href').replace('.html', '')); if (!x) continue;
    const b = document.createElement('span'); b.className = x.ok ? 'badge ok' : 'badge warn'; b.textContent = x.ok ? 'ready' : 'needs a RunPod key';
    a.querySelector('h2').appendChild(b);
  }
} catch (e) { /* the list still works */ }
})();
for (const el of document.querySelectorAll('[data-prog]')) { try { const s = JSON.parse(localStorage.getItem('nvl:' + el.dataset.prog) || '{}'); const n = Object.values(s.done || {}).filter(Boolean).length; if (n) { el.textContent = 'In progress: ' + n + ' section(s) done'; el.classList.add('on'); } } catch (e) { /* not started */ } }`;
  return chrome('Lessons', index, css, body, 'lessons.html', script);
}

// ---------- verification of what was written ----------
/** The text of every code block in a lexed section, depth first in document order (lists and quotes hold blocks of their own). */
function codeTokens(tokens) {
  const out = [];
  for (const t of tokens) {
    if (t.type === 'code') out.push(t.text);
    else if (t.type === 'list') for (const item of t.items) out.push(...codeTokens(item.tokens || []));
    else if (t.tokens) out.push(...codeTokens(t.tokens));
  }
  return out;
}
const marked = new Marked({ gfm: true, breaks: false });

function verifyLesson(lesson, srcText, sections, enhFile, siteFile) {
  const tag = lesson.id;
  check(sections.map((s) => s.raw).join('') === srcText, `${tag}: the sections partition the source file exactly`, 'their concatenation differs from the file');
  const html = fs.readFileSync(siteFile, 'utf8');
  const raws = [...html.matchAll(/<template class="srcraw" data-section="([^"]+)">([\s\S]*?)<\/template>/g)].map((m) => [m[1], unesc(m[2])]);
  check(raws.length === sections.length, `${tag}: the page carries every section's source text`, `${raws.length} of ${sections.length}`);
  check(raws.map((r) => r[1]).join('') === srcText, `${tag}: the page's source text, joined, is the source file`, 'the text on the page differs from the file');
  const shown = [...html.matchAll(/<figure class="code[^"]*" data-code-id="([^"]+)">[\s\S]*?<pre><code>([\s\S]*?)<\/code><\/pre>/g)]
    .filter((m) => /\.c\d+$/.test(m[1])).map((m) => unesc(m[2]));
  // The code blocks the markdown parser finds in each section, in order (fenced, indented, and fenced inside a list item or a quote):
  // exactly what the page shows and the Copy button copies.
  const want = sections.flatMap((s) => codeTokens(marked.lexer(s.raw)));
  check(shown.length === want.length && shown.every((t, i) => t === want[i]), `${tag}: every code block shown and copied equals the source's (${want.length} blocks)`,
    `page ${shown.length} vs source ${want.length}${shown.length === want.length ? ', first difference at block ' + (shown.findIndex((t, i) => t !== want[i]) + 1) : ''}`);
  // An independent look: the top-level fences found without the parser. The parser may find more (indented or nested ones), never fewer.
  const topLevel = fencedBlocks(srcText);
  check(want.length >= topLevel.length && topLevel.every((t) => want.includes(t)), `${tag}: every top-level fenced block in the file is among them (${topLevel.length} of ${want.length})`, 'a fenced block of the file is not on the page');
  for (const g of enhFile.groups || []) check(g.sections.every((id) => sections.some((s) => s.id === id)), `${tag}: every section of the group ${g.id} exists`, g.sections.filter((id) => !sections.some((s) => s.id === id)).join(', '));
  // Vendor tabs (groups marked "vendor") are the same lesson for different GPUs: same number of steps, same closing title.
  const vendors = (enhFile.groups || []).filter((g) => g.vendor);
  if (vendors.length > 1) {
    const shape = (g) => { const ss = g.sections.map((id) => sections.find((s) => s.id === id)).filter(Boolean); return { steps: ss.filter((s) => /^[A-Z]?\d+\.\s/.test(s.title || '')).length, closing: ss.length ? ss[ss.length - 1].title : '' }; };
    const first = shape(vendors[0]);
    for (const g of vendors.slice(1)) {
      const sh = shape(g);
      check(sh.steps === first.steps, `${tag}: the vendor tabs ${vendors[0].id} and ${g.id} have the same number of steps`, `${first.steps} against ${sh.steps}`);
      check(sh.closing === first.closing, `${tag}: the vendor tabs ${vendors[0].id} and ${g.id} close with the same section title`, `"${first.closing}" against "${sh.closing}"`);
    }
  }
  const unknownBlocks = Object.keys(enhFile.blocks || {}).filter((id) => !html.includes(`data-code-id="${id}"`));
  check(unknownBlocks.length === 0, `${tag}: every block named in the enhancements is a block of the workshop text`, `not found: ${unknownBlocks.join(', ')}`);
  for (const s of Object.values(enhFile.sections || {})) for (const r of s.evidence || []) if (r.block) check(html.includes(`data-run="${r.block}"`), `${tag}: the evidence item "${r.label}" is tied to a step that can run`, r.block);
  const entries = enhFile.sections || {};
  const missing = sections.filter((s) => !entries[s.id]);
  check(missing.length === 0, `${tag}: every section has an enhancement or an explicit skip`, `missing: ${missing.map((s) => s.id).join(', ')}`);
  const stale = Object.keys(entries).filter((id) => !sections.some((s) => s.id === id));
  check(stale.length === 0, `${tag}: no enhancement is for a section that is gone`, `stale: ${stale.join(', ')}`);
  for (const s of sections) {
    const e = entries[s.id];
    if (!e) continue;
    if (!e.sourceHash) warnings.push(`${tag}/${s.id}: no sourceHash (run --stamp once the enhancement is reviewed)`);
    else if (e.sourceHash !== s.hash) warnings.push(`${tag}/${s.id}: the workshop text changed since this enhancement was written (${e.sourceHash} -> ${s.hash}): review it, then --stamp`);
    for (const c of e.checks || []) {
      check(Number.isInteger(c.answer) && c.answer >= 0 && c.answer < c.choices.length, `${tag}/${s.id}: question answer is one of its choices`, c.q);
    }
  }
}

// ---------- no secrets, no addresses in what we publish ----------
// Our own files and the generated pages (outside the owner's text, which carries its own documented example addresses) must hold no IP
// address and no password-like value: logins are typed into the local helper and kept in artifact/.local, never in a file we ship.
// Read online there is no helper: offline.js stands in for it, with the recorded runs (build/replay.json) and this skill's defaults.
const offlineHtml = () => `<script src="replay.js"></script><script>${readText(path.join(HERE, 'offline.js'))}</script>`;
function offlineSite(runs) {
  const none = path.join(HERE, 'no-saved-model'), model = chosenModel(none);
  const steps = Object.fromEntries(Object.entries(runs).filter(([id]) => !id.startsWith('__')).map(([id, r]) => [id, { lesson: r.lesson, server: r.where === 'server', gpus: r.lesson === 'module-4' ? 2 : 1 }]));
  const evidence = Object.fromEntries(Object.entries(runs).filter(([id]) => id.startsWith('__evidence:')).map(([id, rules]) => [id.slice(11), rules.map((r) => ({ block: r.block }))]));
  const lessonTabs = [1, 2, 3, 4, 5].map((n) => ({ id: `module-${n}`, title: `Module ${n}`, ok: true, why: `Runs on a rented RunPod pod with ${n === 4 ? 'two GPUs' : 'one GPU'}.` }));
  lessonTabs.push({ id: 'intel', title: 'Intel over SSH', ok: false, why: 'No lesson uses it yet. A computer saved below is kept for it.' });
  return { name: 'edge-ai', title: 'Edge AI Learning', prefix: 'edge-ai-learning-', walkGif: '../assets/edgeai-start.gif',
    tour: { page: 'setup.html', label: 'Get set up', ready: { sel: '#pods .podlist > *' }, look: [{ sel: '#model h2', block: 'start' }, { sel: '#pods h2', block: 'start' }] }, results: 'https://github.com/Arshu/arshu-edge-ai/blob/main/Verification/README.md',
    steps, evidence, model, modelView: { chosen: model.id, small: smallModel(none).id, models: MODELS }, pods: { chosen: { single: 'auto', multi: 'auto' }, minutes: 60, own: [] }, lessonTabs };
}
function writeReplay(runs) {
  const file = path.join(HERE, 'replay.json');
  const recorded = fs.existsSync(file) ? JSON.parse(readText(file)) : { steps: {} };
  const data = JSON.stringify({ ...recorded, site: offlineSite(runs) }).replace(/</g, '\\u003c');
  fs.writeFileSync(path.join(SITE, 'replay.js'), `window.__REPLAY = ${data};\n`);
}

function scanSecrets() {
  const ip = /\b(?!127\.0\.0\.1\b|0\.0\.0\.0\b)(?:\d{1,3}\.){3}\d{1,3}\b/;
  const pw = /\b(?:p\/w|passwd|password|pwd)\b\s*[:=]\s*["'`]?(?![<{$"'`\s]|student(?:NN|\d\d)\b)[^\s"'`,;)]{3,}/i;
  const files = [];
  const walk = (dir, filter) => { for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) { const f = path.join(dir, e.name); if (e.isDirectory()) { if (!['node_modules', '.local', 'source'].includes(e.name)) walk(f, filter); } else if (filter(f)) files.push(f); } };
  walk(path.resolve(HERE, '../enhance'), (f) => f.endsWith('.json'));
  walk(path.resolve(HERE, '../site'), (f) => /\.(html|json)$/.test(f));
  for (const f of ['about.json', 'event.json', 'lessons.json']) files.push(path.join(HERE, f));
  const bad = [];
  for (const f of files) {
    let text = fs.readFileSync(f, 'utf8');
    text = text.replace(/<!--src-->[\s\S]*?<!--\/src-->/g, '');
    if (path.basename(f) === 'runs.json') continue; // commands the helper runs, made from the owner's text: scanned as source
    const m = ip.exec(text) || pw.exec(text);
    if (m) bad.push(`${path.relative(path.resolve(HERE, '..'), f)}: ${m[0].slice(0, 12)}...`);
  }
  check(bad.length === 0, 'no IP address and no password-like value in our files or the generated pages', bad.join('; '));
}

// ---------- main ----------
function main() {
  const index = JSON.parse(readText(path.join(HERE, 'lessons.json')));
  const srcDir = path.resolve(HERE, index.source.dir);
  const local = index.source.kind === 'local';
  let commit = 'working-tree';
  if (!local) {
    try { commit = execFileSync('git', ['-C', srcDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { commit = ''; }
    check(/^[0-9a-f]{40}$/.test(commit), 'the source is a git clone with a known commit', srcDir);
    const dirty = (() => { try { return execFileSync('git', ['-C', srcDir, 'status', '--porcelain'], { encoding: 'utf8' }).trim(); } catch { return 'unknown'; } })();
    check(dirty === '', 'the source clone has no local changes (it must be the published text)', dirty.split('\n')[0]);
  }
  const src = { repo: index.source.repo || '', commit, public: !local };
  const css = readText(path.join(HERE, 'style.css'));
  const allRuns = {};
  const js = readText(path.join(HERE, 'client.js'));
  fs.mkdirSync(SITE, { recursive: true });
  for (const lesson of index.lessons) {
    const srcText = readText(path.join(srcDir, lesson.file));
    const sections = splitSections(srcText);
    if (ARGS.includes('--sections')) {
      console.log(`# ${lesson.id}: ${sections.length} sections (id | source lines | code blocks)`);
      for (const s of sections) console.log(`${s.id} | ${s.firstLine}-${s.lastLine} | ${codeTokens(marked.lexer(s.raw)).length}`);
      continue;
    }
    // `enhance` is one file or a list of files (so several authors can work on one lesson): sections and blocks are merged by id, a later file
    // adds to an earlier one, and the same section or block in two files is an error.
    const enhPaths = [].concat(lesson.enhance).map((f) => path.resolve(HERE, f));
    const parts = enhPaths.map((f) => (fs.existsSync(f) ? JSON.parse(readText(f)) : { sections: {} }));
    const enhFile = { sections: {}, blocks: {} };
    parts.forEach((part, k) => {
      for (const [id, v] of Object.entries(part.sections || {})) { check(!(id in enhFile.sections), `${lesson.id}: section ${id} is in one enhancement file only`, path.basename(enhPaths[k])); enhFile.sections[id] = v; }
      for (const [id, v] of Object.entries(part.blocks || {})) { check(!(id in enhFile.blocks), `${lesson.id}: block ${id} is in one enhancement file only`, path.basename(enhPaths[k])); enhFile.blocks[id] = v; }
      if (part.recap) enhFile.recap = part.recap;
      if (part.groups) enhFile.groups = part.groups;
    });
    if (STAMP) {
      parts.forEach((part, k) => {
        for (const s of sections) if (part.sections?.[s.id]) part.sections[s.id].sourceHash = s.hash;
        fs.writeFileSync(enhPaths[k], JSON.stringify(part, null, 2) + '\n');
      });
      console.log(`stamped ${lesson.id}: ${sections.length} sections in ${enhPaths.length} file(s)`);
      continue;
    }
    const siteFile = path.join(SITE, `${lesson.id}.html`);
    const runs = {};
    fs.writeFileSync(siteFile, lessonPage(lesson, sections, enhFile, src, css, js, index, runs));
    Object.assign(allRuns, runs);
    verifyLesson(lesson, srcText, sections, enhFile, siteFile);
    console.log(`built ${path.relative(process.cwd(), siteFile)} (${sections.length} sections, ${fencedBlocks(srcText).length} code blocks)`);
  }
  if (STAMP) return 0;
  const about = JSON.parse(readText(path.join(HERE, 'about.json')));
  about.event = JSON.parse(readText(path.join(HERE, 'event.json')));
  check(['online', 'in-person', 'hybrid'].includes(about.event.mode), 'event.json: mode is online, in-person or hybrid', String(about.event.mode));
  fs.writeFileSync(path.join(SITE, 'lessons.html'), lessonsPage(index, index.lessons, css));
  fs.writeFileSync(path.join(SITE, 'index.html'), introPage(about, index, css));
  fs.writeFileSync(path.join(SITE, 'setup.html'), setupPage(about, index, css));
  fs.writeFileSync(path.join(SITE, 'walk.html'), walkPage(about, index, css));
  fs.writeFileSync(path.join(SITE, 'analysis.html'), analysisPage(about, index, css));
  if (!about.event.conductors?.length) console.log('  [info] event.json: no conductors given, none shown');
  if (!about.event.contact) console.log('  [info] event.json: no contact given, none shown');
  if (about.event.mode !== 'online' && !(about.event.date && about.event.venue)) console.log('  [info] event.json: an in-person session without a date and venue');
  fs.writeFileSync(path.join(SITE, 'runs.json'), JSON.stringify(allRuns, null, 2));
  writeReplay(allRuns);
  scanSecrets();
  check(Object.keys(allRuns).length > 0, 'runs.json lists the blocks that can run', 'none');
  if (VERBOSE) for (const c of checks) console.log(`  [${c.ok ? 'PASS' : 'FAIL'}] ${c.what}${c.ok || !c.detail ? '' : ' -- ' + c.detail}`);
  for (const w of warnings) console.log(`  [warn] ${w}`);
  const failed = checks.filter((c) => !c.ok).length;
  console.log(failed === 0 ? `PASS: ${checks.length} checks, ${warnings.length} warning(s)` : `FAIL: ${failed} of ${checks.length} checks`);
  if (failed) for (const e of errors) console.log(`  - ${e}`);
  return failed === 0 ? 0 : 1;
}

process.exitCode = main();

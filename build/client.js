(() => {
  const lesson = document.body.dataset.lesson;
  const KEY = 'nvl:' + lesson;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  let state = load();
  state.done = state.done || {}; state.answers = state.answers || {}; state.notes = state.notes || {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: the page still works */ } };

  // ---- Copy: the text is the code block's own text, exactly what the workshop repo has ----
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button.copy');
    if (!b) return;
    const code = b.closest('figure.code').querySelector('pre code').textContent;
    const ok = await copyText(code);
    const old = 'Copy';
    b.textContent = ok ? 'Copied' : 'Copy failed: select the text';
    b.classList.toggle('ok', ok);
    window.__lastCopied = ok ? code : window.__lastCopied;
    setTimeout(() => { b.textContent = old; b.classList.remove('ok'); }, 1600);
  });

  // ---- progress: sections marked done ----
  const sections = [...document.querySelectorAll('section.sec[data-sec]')];
  function paint() {
    const vis = sections.filter((s) => !s.classList.contains('grp-off'));
    const n = vis.filter((s) => state.done[s.dataset.sec]).length;
    for (const s of sections) s.classList.toggle('is-done', !!state.done[s.dataset.sec]);
    for (const m of document.querySelectorAll('[data-mirror]')) m.checked = !!state.done[m.dataset.mirror];
    for (const c of document.querySelectorAll('input[data-done]')) c.checked = !!state.done[c.dataset.done];
    const bar = document.getElementById('bar'), t = document.getElementById('bar-t');
    if (bar) bar.style.width = (vis.length ? Math.round(100 * n / vis.length) : 0) + '%';
    if (t) t.textContent = n + ' of ' + vis.length + ' sections done';
  }
  document.addEventListener('nvl:group', paint);
  document.addEventListener('change', (e) => {
    const c = e.target.closest('input[data-done]');
    if (!c) return;
    state.done[c.dataset.done] = c.checked; save(); paint();
  });

  // ---- predict: the guess is kept, the expectation revealed on request ----
  for (const box of document.querySelectorAll('[data-predict]')) {
    const id = box.dataset.predict, ta = box.querySelector('textarea');
    ta.value = state.notes['p:' + id] || '';
    ta.addEventListener('input', () => { state.notes['p:' + id] = ta.value; save(); });
    box.querySelector('.reveal').addEventListener('click', () => { box.querySelector('.expect').hidden = false; });
  }
  for (const ta of document.querySelectorAll('textarea[data-reflect]')) {
    ta.value = state.notes['r:' + ta.dataset.reflect] || '';
    ta.addEventListener('input', () => { state.notes['r:' + ta.dataset.reflect] = ta.value; save(); });
  }

  // ---- questions: pick one, press Check ----
  function showQ(q, pick) {
    const right = Number(q.dataset.answer) === pick;
    q.classList.remove('right', 'wrong'); q.classList.add(right ? 'right' : 'wrong');
    q.querySelectorAll('.choice').forEach((c, i) => c.classList.toggle('picked', i === pick));
    q.querySelector('.why').hidden = false;
  }
  for (const q of document.querySelectorAll('.q[data-q]')) {
    const id = q.dataset.q, saved = state.answers[id];
    if (Number.isInteger(saved)) { const r = q.querySelector(`input[value="${saved}"]`); if (r) r.checked = true; showQ(q, saved); }
    q.querySelector('.check').addEventListener('click', () => {
      const r = q.querySelector('input:checked');
      if (!r) return;
      const pick = Number(r.value);
      state.answers[id] = pick; save(); showQ(q, pick);
    });
  }

  // ---- sidebar follows the reading position ----
  const nav = new Map([...document.querySelectorAll('[data-nav]')].map((a) => [a.dataset.nav, a]));
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { nav.forEach((a) => a.classList.remove('on')); nav.get(en.target.id)?.classList.add('on'); }
  }, { rootMargin: '-10% 0px -80% 0px' });
  document.querySelectorAll('section.sec').forEach((s) => io.observe(s));

  // ---- running commands on this PC (only through the local helper, and only after the PC check passed) ----
  const H = window.__HELPER;
  const banner = document.getElementById('helper-banner');
  let helper = null;
  let ready = false;
  const call = (p, method = 'GET', body) => fetch(p, { method, headers: { 'x-helper-token': H.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  function say(html, cls) { if (banner) { banner.className = 'banner ' + (cls || ''); banner.innerHTML = html; } }

  async function initHelper() {
    if (!H) { say('Read-only view: you can read, answer and copy here. To <strong>run</strong> the steps, open this lesson from the workshop launcher.', 'info'); return; }
    try { helper = await (await call('/api/state')).json(); } catch { say('The workshop helper is not answering. Start the lesson again from the launcher.', 'bad'); return; }
    if (H.offline) say('Simulated: <strong>Run</strong> replays what a recorded run printed on a rented pod. In the downloaded skill it runs on a pod you start.', 'info');
    ready = true;
    if (!H.offline) say('The steps run on the <strong>rented pod</strong> in the box below, not on this PC. <button type="button" class="linkbtn" id="resetwin">Start a fresh shell</button>', 'good');
    document.getElementById('resetwin')?.addEventListener('click', async () => { await call('/api/reset', 'POST', {}); say('A fresh shell on the pod will be used for the next command (variables from earlier steps are gone).', 'info'); });
    for (const bar of document.querySelectorAll('.runbar[data-run]')) {
      const runBtn = bar.querySelector('.run');
      if (runBtn) { runBtn.hidden = false; runBtn.textContent = H.offline ? 'Run on the pod (simulated)' : 'Run on the pod'; }
      const cw = bar.querySelector('.copyws');
      cw.hidden = false; cw.textContent = 'Copy this command';
      cw.addEventListener('click', async () => { const ok = await copyText(bar.querySelector('code.script').textContent); cw.textContent = ok ? 'Copied' : 'Copy failed'; setTimeout(() => { cw.textContent = 'Copy this command'; }, 1600); });
      if (runBtn) runBtn.addEventListener('click', () => runBlock(bar));
    }
  }

  // ---- the pod for this lesson: price, start (two presses, it costs money), remove. Same calls and classes as arshu-local-ai. ----
  function initPod() {
    const box = document.querySelector('.podtarget');
    if (!box || !helper) return;
    const role = document.body.dataset.role, count = role === 'multi' ? 2 : 1;
    const q = (s) => box.querySelector(s);
    const state = q('.podstate'), line = q('.podplan'), start = q('.podstart'), prices = q('.podprices');
    let plan = null, timer = 0, armed = 0;
    const say2 = (cls, text) => { state.className = 'macstate podstate ' + cls; state.textContent = text; };
    const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const show = (rp) => {
      const p = rp.pod;
      q('.podnew').hidden = !!p; q('.podlive').hidden = !p;
      clearTimeout(timer);
      if (!p) return;
      q('.podsays').textContent = p.count + 'x ' + p.gpu + ' at $' + p.perHr.toFixed(2) + ' an hour. ' + (p.ready ? 'Ready.' : 'Starting: this takes a few minutes.') + ' It costs money until you remove it; it is removed at ' + clock(p.until) + ' at the latest.'
        + (p.count < count ? ' This lesson needs two GPUs: remove this pod first.' : '');
      if (!p.ready) timer = setTimeout(refresh, 10000);
    };
    const refresh = async () => { const r = await (await call('/api/runpod')).json(); show(r); if (r.error) say2('bad', r.error); return r; };
    // what the pod chosen on Get set up costs now
    async function look() {
      armed = 0; plan = null; start.disabled = true; start.textContent = 'Start a pod';
      line.textContent = 'Looking up what would be rented...'; say2('', '');
      const r = await (await call('/api/runpod/plan', 'POST', { role })).json();
      if (r.error) { line.textContent = ''; return say2('bad', r.error); }
      plan = r.plan;
      line.textContent = plan.name + ': ' + (plan.gpuName ? (plan.count > 1 ? plan.count + ' x ' : '') + plan.gpuName + (plan.memory ? ', ' + plan.memory + ' GB' : '') + (plan.perHr ? ', $' + plan.perHr.toFixed(2) + ' an hour' : '') + ', ' : '') + 'removed after ' + plan.minutes + ' minutes.';
      start.disabled = !!plan.problem;
      say2(plan.problem ? 'bad' : '', plan.problem || 'Price now. Nothing is rented yet.');
    }
    // pods of other workshops (or none) on the same account: shown, never touched
    async function others() {
      const el = q('.podothers');
      try {
        const a = await (await call('/api/runpod/account')).json();
        const list = (a.pods || []).filter((p) => !p.name.startsWith('edge-ai-learning-'));
        el.hidden = !list.length;
        el.textContent = list.length ? 'Also on your RunPod account: ' + list.map((p) => p.name + ' (started by ' + p.startedBy + ', $' + p.perHr.toFixed(2) + ' an hour)').join('; ') + '. This lesson does not use or remove it.' : '';
      } catch { el.hidden = true; }
    }
    others(); setInterval(others, 30000);
    prices.addEventListener('click', look);
    // renting costs money: the first press says what it will cost, the second rents
    start.addEventListener('click', async () => {
      if (!plan || plan.problem) return;
      if (Date.now() >= armed) { armed = Date.now() + 8000; start.textContent = 'Press again to rent: up to $' + (plan.perHr * plan.minutes / 60).toFixed(2); setTimeout(() => { if (Date.now() >= armed) start.textContent = 'Start a pod'; }, 8100); return; }
      armed = 0; start.textContent = 'Start a pod'; start.disabled = true; say2('', 'Renting...');
      const r = await (await call('/api/runpod/start', 'POST', { role, maxPerHr: plan.perHr })).json();
      start.disabled = false;
      // the offer can be gone by the time it is asked for: look again, and keep what RunPod said
      if (r.error) { await look(); return say2('bad', r.error); }
      say2('', ''); show(r); document.dispatchEvent(new Event('isw:podnew'));
    });
    const remove = async () => {
      say2('', 'Removing...');
      const r = await (await call('/api/runpod/remove', 'POST', {})).json();
      if (r.error) return say2('bad', r.error);
      show(r); await look(); say2('good', 'The pod is removed. Nothing is costing money now.');
    };
    q('.podremove').addEventListener('click', async () => { await remove(); document.dispatchEvent(new Event('isw:podnew')); });
    document.addEventListener('isw:pod', async () => { await refresh(); await look(); }); // removed from the banner
    const end = document.getElementById('podend');
    if (end) {
      end.hidden = false;
      document.getElementById('podend-remove').addEventListener('click', async () => { await remove(); document.getElementById('podend-msg').textContent = state.textContent; });
      document.getElementById('podend-keep').addEventListener('click', () => { document.getElementById('podend-msg').textContent = 'Kept. It costs money while it exists: remove it when you finish.'; });
    }
    refresh().then((r) => {
      if (!r.source) return say2('bad', 'No RunPod API key: add one on Get set up.');
      prices.disabled = false;
      if (!r.pod) look(); else say2('', '');
    });
  }

  // A "Do it for me" step downloads or changes things: ask once, in the page, before it runs.
  function askFirst(bar, box) {
    return new Promise((resolve) => {
      let ask = bar.querySelector('.confirm');
      if (ask) ask.remove();
      ask = document.createElement('div'); ask.className = 'confirm';
      const about = box.querySelector('.about');
      ask.innerHTML = '<p></p><button type="button" class="btn go">Yes, do it</button> <button type="button" class="btn ghost no">Cancel</button>';
      ask.querySelector('p').textContent = (about ? about.textContent : 'This runs a command on your PC.') + ' Go ahead?';
      bar.insertBefore(ask, bar.querySelector('.preview'));
      ask.querySelector('.go').addEventListener('click', () => { ask.remove(); resolve(true); });
      ask.querySelector('.no').addEventListener('click', () => { ask.remove(); resolve(false); });
    });
  }

  // A server step needs a pod that does not exist yet (or is too small): say what it costs and start it only when the learner agrees.
  function askPod(head, gate) {
    const q = gate.quote;
    return new Promise((resolve) => {
      const wrap = document.createElement('div'); wrap.className = 'confirm';
      const p = document.createElement('p');
      p.textContent = (gate.replace ? 'This step needs a bigger pod than the one running. The running pod would be removed, and what you set up on it is lost: the skill prepares the new one with what this module needs. ' : 'This step runs on a server, and none is running yet. ')
        + 'Start a rented pod: ' + q.count + 'x ' + q.gpu + ', about $' + q.perHr.toFixed(2) + ' per hour. You remove it yourself when you finish (the last step of the lesson has a button, and a banner shows while it runs). The price listed here can be lower than what RunPod really charges, so it is checked once the pod exists, and the pod is removed at once if a ' + q.minutes + '-minute run would cost more than $' + q.usdCap.toFixed(2) + '.';
      const idleRow = document.createElement('p');
      const idleLabel = document.createElement('label'); idleLabel.textContent = 'If no step runs for ';
      const idleInput = document.createElement('input'); idleInput.type = 'number'; idleInput.min = '5'; idleInput.max = '120'; idleInput.size = 4; idleInput.value = String(gate.idleMinutes || 30);
      idleLabel.append(idleInput, document.createTextNode(' minutes, remove the pod automatically (you can change this; it never goes above ' + q.minutes + ' minutes in total, whatever happens). '));
      idleRow.append(idleLabel);
      const go = document.createElement('button'); go.type = 'button'; go.className = 'btn go'; go.textContent = 'Yes, start the pod';
      const no = document.createElement('button'); no.type = 'button'; no.className = 'btn ghost no'; no.textContent = 'Cancel';
      wrap.append(p, idleRow, go, document.createTextNode(' '), no); head.after(wrap);
      go.addEventListener('click', async () => {
        const idleMinutes = Math.min(120, Math.max(5, Number(idleInput.value) || 30));
        wrap.remove(); head.className = 'out-h'; head.textContent = 'Starting the pod and signing in... usually one to three minutes.';
        const r = await call('/api/runpod/up', 'POST', { tier: q.tier, usd: q.usdCap, replace: !!gate.replace, idleMinutes }).then((x) => x.json()).catch((e) => ({ error: e.message }));
        if (r.error) { head.className = 'out-h bad'; head.textContent = r.error; resolve(false); } else resolve(true);
      });
      no.addEventListener('click', () => { wrap.remove(); head.className = 'out-h'; head.textContent = 'Cancelled. Nothing was started and nothing costs money.'; resolve(false); });
    });
  }

  async function runBlock(bar) {
    const id = bar.dataset.run, btn = bar.querySelector('.run'), out = bar.querySelector('.out'), pre = out.querySelector('pre'), head = out.querySelector('.out-h');
    const box = bar.closest('.box.action');
    if (box && !(await askFirst(bar, box))) return;
    out.hidden = false; pre.textContent = ''; head.className = 'out-h'; head.textContent = H.offline ? 'Replaying a recorded run...' : 'Running...'; btn.disabled = true;
    const lineEls = []; let lastWasRedraw = false;
    const add = (text, isErr, redraw) => {
      if (redraw && lastWasRedraw && lineEls.length) { lineEls[lineEls.length - 1].textContent = text + '\n'; return; }
      const span = document.createElement('span'); span.className = isErr ? 'err' : ''; span.textContent = text + '\n'; pre.appendChild(span); lineEls.push(span);
      lastWasRedraw = !!redraw; pre.scrollTop = pre.scrollHeight;
    };
    try {
      const r = await call('/api/run', 'POST', { block: id, script: (window.__nvlEdited && window.__nvlEdited(id)) || undefined });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        head.className = 'out-h bad'; head.textContent = e.error || ('The helper refused (' + r.status + ')'); return;
      }
      const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line) continue;
          const ev = JSON.parse(line);
          if (ev.t === 'out') add(ev.s, ev.e, ev.r);
          else if (ev.t === 'end' && H.offline) { head.className = 'out-h good'; head.textContent = 'Simulated: what a recorded run printed on ' + ev.at + '. Nothing ran on your computer. Run the downloaded skill to see your own results.'; }
          else if (ev.t === 'end') { const secs = (ev.ms / 1000).toFixed(1); head.className = 'out-h ' + (ev.code === 0 ? 'good' : 'bad'); head.textContent = ev.code === 0 ? 'Finished OK (' + secs + ' s)' : 'Finished with a problem (code ' + ev.code + ', ' + secs + ' s): read the output above'; }
        }
      }
    } catch (e) { head.className = 'out-h bad'; head.textContent = 'Lost the connection to the helper: ' + e.message; }
    finally { btn.disabled = false; document.dispatchEvent(new Event('isw:ran')); }
  }

  // ---- the completion list that ticks itself from what ran here ----
  function initEvidence() { document.querySelectorAll('[data-evidence]').forEach(initEvidenceBox); }
  function initEvidenceBox(box) {
    const nk = (i) => (box.dataset.evidence === lesson ? 'ev:' + i : 'ev:' + box.dataset.evidence + ':' + i);
    const items = [...box.querySelectorAll('li[data-ev]')], btn = box.querySelector('.evcheck');
    let last = null;
    const paint = () => items.forEach((li, i) => {
      const r = last ? last[i] : null, cb = li.querySelector('.evm input'), ic = li.querySelector('.ic'), s = li.querySelector('.evs');
      const mine = !!state.notes[nk(i)], auto = !!(r && r.ok);
      cb.checked = mine;
      ic.textContent = (mine || auto) ? '\u2714' : '\u00b7'; ic.className = 'ic' + ((mine || auto) ? ' ok' : '');
      s.textContent = auto ? '(shown by the output of the step you ran here)' : (r && r.why ? '(' + r.why + ')' : '');
    });
    async function refresh() {
      if (H && helper && ready) { try { last = await (await call('/api/evidence', 'POST', { lesson: box.dataset.evidence })).json(); } catch { last = null; } }
      paint();
    }
    items.forEach((li, i) => li.querySelector('.evm input').addEventListener('change', (e) => { state.notes[nk(i)] = e.target.checked; save(); paint(); }));
    if (btn && H && helper && ready) { btn.hidden = false; btn.addEventListener('click', refresh); }
    document.addEventListener('isw:ran', refresh);
    refresh();
  }

  initHelper().then(() => { initPod(); initEvidence(); });

  document.getElementById('reset')?.addEventListener('click', () => {
    if (!confirm('Forget what you ticked, answered and wrote on this lesson?')) return;
    state = { done: {}, answers: {}, notes: {} }; save(); location.reload();
  });
  paint();
})();

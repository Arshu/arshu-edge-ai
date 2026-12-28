// The Get set up page: the list of computers reached over SSH, and the form that adds one. Only with the workshop helper: read online, the form stays hidden. The password goes to the
// helper on this PC once and is not kept, here or there.
(() => {
  const box = document.getElementById('ssh');
  const H = window.__HELPER;
  if (!box || !H) return;
  const $ = (s) => box.querySelector(s);
  const form = $('form'), state = $('.macstate'), trust = $('.mactrust');
  const call = (p, method = 'GET', body) => fetch(p, { method, headers: { 'x-helper-token': H.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
  const type = () => form.elements.type.value;
  const say = (text, cls) => { state.className = 'macstate ' + (cls || ''); state.textContent = text; };
  const showFields = () => { for (const el of box.querySelectorAll('[data-for]')) el.hidden = !el.dataset.for.split(' ').includes(type()); trust.hidden = true; };

  async function send(extra) {
    const f = form.elements;
    const body = { type: type(), host: (type() === 'alias' ? f.alias : f.host).value, user: f.user.value, port: f.port.value, keyPath: f.keyPath.value, secret: f.password.value, ...extra };
    trust.hidden = true; say('Connecting...');
    let r; try { r = await call('/api/ssh/connect', 'POST', body); } catch (e) { return say('The helper did not answer: ' + e.message, 'bad'); }
    if (r.error) return say(r.error, 'bad');
    if (r.trust) {
      say('This computer is new to this PC. Its fingerprint is ' + r.trust.fingerprint + '. To compare, run on that computer: ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub', '');
      trust.hidden = false; trust.onclick = () => send({ trust: r.trust.fingerprint });
      return;
    }
    f.password.value = '';
    say('Saved: ' + r.label + (r.system ? ' (' + r.system + ')' : '') + '.' + (r.installedKey ? ' A key was added to that computer and the password was not kept.' : '') + '', 'good');
    show();
  }

  box.hidden = false;
  form.addEventListener('submit', (e) => { e.preventDefault(); send(); });
  form.addEventListener('change', (e) => { if (e.target.name === 'type') showFields(); });
  async function show() {
    const list = $('.sshlist');
    const { computers = [] } = await call('/api/ssh');
    list.textContent = '';
    for (const c of computers) {
      const li = document.createElement('li'), dot = document.createElement('span'), name = document.createElement('span'), sys = document.createElement('span'), side = document.createElement('span'), rm = document.createElement('button');
      dot.className = 'dot'; name.className = 'name'; name.textContent = c.id; sys.className = 'desc'; sys.textContent = c.system || '';
      side.className = 'side-act'; rm.type = 'button'; rm.className = 'quiet'; rm.textContent = 'Remove';
      rm.addEventListener('click', async () => { await call('/api/ssh/remove', 'POST', { id: c.id }); show(); });
      side.append(rm); li.append(dot, name, sys, side); list.append(li);
    }
    $('.sshsaved').hidden = !computers.length;
    $('.macnext').hidden = !computers.length;
    document.dispatchEvent(new Event('isw:setup'));
  }
  show();
  showFields();
})();

// RunPod on the same page: which key is in use, and adding one. The key goes to the helper only and is never shown.
(() => {
  const H = window.__HELPER, box = document.getElementById('runpod');
  if (!H || !box) return;
  box.hidden = false;
  const state = box.querySelector('.rpstate'), form = box.querySelector('form'), forget = box.querySelector('.rpforget');
  const call = async (p, body) => (await fetch(p, { method: body ? 'POST' : 'GET', headers: { 'x-helper-token': H.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  const show = (v, tested) => {
    forget.hidden = v.source !== 'added';
    state.className = 'macstate rpstate ' + (tested ? 'good' : '');
    state.textContent = v.source ? (v.source === 'env' ? 'Using RUNPOD_API_KEY from this computer.' : 'Using the key you added.') + (tested ? ' RunPod accepted it.' : ' Press Save and test to try it.') : 'No key yet.';
  };
  const bad = (m) => { state.className = 'macstate rpstate bad'; state.textContent = m; };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = form.apikey.value; form.apikey.value = '';
    state.className = 'macstate rpstate'; state.textContent = 'Asking RunPod...';
    const r = await call('/api/runpod/key', { key });
    if (r.error) bad(r.error); else show(r, true);
    document.dispatchEvent(new Event('isw:setup'));
  });
  forget.addEventListener('click', async () => { const r = await call('/api/runpod/forget', {}); if (r.error) bad(r.error); else show(r); document.dispatchEvent(new Event('isw:setup')); });
  call('/api/runpod').then((v) => show(v));
})();

// What the setup allows, on the same page; it follows every save and removal.
(() => {
  const H = window.__HELPER, box = document.getElementById('canrun');
  if (!H || !box) return;
  const list = box.querySelector('.canrun');
  const load = async () => {
    let tabs = [];
    try { tabs = (await (await fetch('/api/tabs', { headers: { 'x-helper-token': H.token } })).json()).lessons || []; } catch { return; }
    list.textContent = '';
    for (const x of tabs.filter((y) => y.id !== 'common')) {
      const li = document.createElement('li'), dot = document.createElement('span'), name = document.createElement('span'), why = document.createElement('span');
      dot.className = x.ok ? 'dot' : 'dot off'; name.className = 'name'; name.textContent = x.title; why.className = 'desc'; why.textContent = x.why;
      li.append(dot, name, why); list.append(li);
    }
    box.hidden = false;
  };
  document.addEventListener('isw:setup', load);
  load();
})();

// The model, on the same page.
(() => {
  const H = window.__HELPER, box = document.getElementById('model');
  if (!H || !box) return;
  box.hidden = false;
  const list = box.querySelector('.modellist'), state = box.querySelector('.modelstate'), form = box.querySelector('.modeladd');
  const call = async (body) => (await fetch('/api/model', { method: body ? 'POST' : 'GET', headers: { 'x-helper-token': H.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  const say = (text, cls) => { state.className = 'macstate modelstate ' + (cls || ''); state.textContent = text; };
  const send = async (body, doing, done) => {
    say(doing);
    const r = await call(body);
    if (r.error) { say(r.error, 'bad'); show(await call()); return false; }
    show(r); say(done, 'good');
    return true;
  };
  const show = (v) => {
    list.textContent = '';
    for (const m of v.models) {
      const row = document.createElement('label'), input = document.createElement('input'), name = document.createElement('span'), desc = document.createElement('span');
      row.className = 'row-opt'; input.type = 'radio'; input.name = 'model'; input.value = m.id; input.checked = m.id === v.chosen;
      name.className = 'name'; name.textContent = m.name; desc.className = 'desc'; desc.textContent = (m.bytes / 1e9).toFixed(1) + ' GB of weights, a ' + m.gpuGb + ' GB GPU. ' + m.about;
      input.addEventListener('change', () => send({ id: m.id }, 'Saving...', 'The steps now use ' + m.name + '.'));
      row.append(input, name, desc);
      if (m.own) {
        const side = document.createElement('span'), rm = document.createElement('button');
        side.className = 'side-act'; rm.type = 'button'; rm.className = 'quiet'; rm.textContent = 'Remove';
        rm.addEventListener('click', (e) => { e.preventDefault(); send({ remove: m.id }, 'Removing...', 'Removed from the list.'); });
        side.append(rm); row.append(side);
      }
      list.append(row);
    }
    const small = box.querySelector('.modelsmall');
    small.textContent = '';
    for (const m of v.models) { const o = document.createElement('option'); o.value = m.id; o.textContent = m.name; small.append(o); }
    small.value = v.small;
  };
  box.querySelector('.modelsmall').addEventListener('change', (e) => send({ small: e.target.value }, 'Saving...', 'Module 5 now uses that as its small model.'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await send({ add: form.elements.url.value }, 'Asking Hugging Face for its size...', 'Added. Pick it in the list to use it.')) form.reset();
  });
  call().then(show);
})();

// The pods, on the same page: one choice for the one-GPU lessons and one for Module 4, from the built-in ones and the learner's own.
(() => {
  const H = window.__HELPER, box = document.getElementById('pods');
  if (!H || !box) return;
  box.hidden = false;
  const state = box.querySelector('.podsetstate'), add = box.querySelector('.podadd'), addBtn = box.querySelector('.podaddbtn'), max = box.querySelector('.podmax');
  const call = async (p, body) => (await fetch(p, { method: body ? 'POST' : 'GET', headers: { 'x-helper-token': H.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  const say = (text, cls) => { state.className = 'macstate podsetstate ' + (cls || ''); state.textContent = text; };
  const send = async (body, done) => {
    const r = await call('/api/pods', body);
    if (r.error) { say(r.error, 'bad'); show(await call('/api/pods')); return; }
    show(r); say(done, 'good');
  };
  const show = (v) => {
    for (const list of box.querySelectorAll('.podlist')) {
      const role = list.dataset.role;
      list.textContent = '';
      for (const p of v.pods) {
        const row = document.createElement('label'), input = document.createElement('input'), name = document.createElement('span'), desc = document.createElement('span');
        row.className = 'row-opt'; input.type = 'radio'; input.name = 'pod-' + role; input.checked = p.id === v.chosen[role];
        name.className = 'name'; name.textContent = p.name; desc.className = 'desc'; desc.textContent = p.about;
        input.addEventListener('change', () => send({ role, id: p.id }, 'Saved. Nothing is rented: the lesson shows the price.'));
        row.append(input, name, desc);
        if (p.own && role === 'single') {
          const side = document.createElement('span'), rm = document.createElement('button');
          side.className = 'side-act'; rm.type = 'button'; rm.className = 'quiet'; rm.textContent = 'Remove';
          rm.addEventListener('click', (e) => { e.preventDefault(); send({ remove: p.id }, 'Removed from the list.'); });
          side.append(rm); row.append(side);
        }
        list.append(row);
      }
    }
    max.value = v.maxPerHr || '';
  };
  async function catalog() {
    const r = await call('/api/runpod/offers', { all: true });
    if (r.error || !r.offers) { add.disabled = addBtn.disabled = true; return; }
    add.textContent = '';
    for (const o of r.offers) { const el = document.createElement('option'); el.value = o.id; el.textContent = o.name + ', ' + o.memory + ' GB: $' + o.perHr.toFixed(2) + ' an hour'; add.append(el); }
    add.disabled = addBtn.disabled = !r.offers.length;
  }
  addBtn.addEventListener('click', () => send({ add: add.value }, 'Added. Pick it in a list to use it.'));
  max.addEventListener('change', () => send({ maxPerHr: max.value || 0 }, 'Saved.'));
  document.addEventListener('isw:setup', catalog);
  call('/api/pods').then(show);
  catalog();
})();

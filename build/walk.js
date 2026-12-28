// The Walkthrough page: two presses start record.mjs through the helper, and its progress line is shown.
(() => {
  const H = window.__HELPER, box = document.getElementById('la-rec');
  if (!H || !box) return;
  box.hidden = false;
  const off = document.querySelector('.walkoffline'); if (off) off.hidden = true;
  const line = box.querySelector('.rec-line');
  const head = { 'x-helper-token': H.token, 'content-type': 'application/json' };
  let running = false;
  const buttons = [['#la-walk', 'Record Walkthrough', true], ['#la-record', 'Record Verification', false]].map(([id, text, walkthrough]) => ({ el: box.querySelector(id), text, walkthrough, until: 0 }));
  const label = () => { for (const b of buttons) { b.el.textContent = Date.now() < b.until ? 'Press again to start' : b.text; b.el.disabled = running; } };
  async function poll() {
    try { const s = await (await fetch('/api/record', { headers: head })).json(); running = !!s.running; if (s.line) line.textContent = 'Recording: ' + s.line; } catch (e) { /* the next poll tries again */ }
    label();
  }
  for (const b of buttons) b.el.addEventListener('click', async () => {
    if (Date.now() >= b.until) { b.until = Date.now() + 3000; label(); setTimeout(label, 3050); return; }
    b.until = 0; running = true; label();
    const r = await fetch('/api/record', { method: 'POST', headers: head, body: JSON.stringify({ walkthrough: b.walkthrough }) });
    if (!r.ok) line.textContent = (await r.json()).error;
    poll();
  });
  poll(); setInterval(poll, 3000);
})();

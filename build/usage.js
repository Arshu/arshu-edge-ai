// The Analysis tab: what the lessons used, read from the helper every 10 seconds.
(() => {
  const H = window.__HELPER, box = document.getElementById('usage');
  if (!H || !box) return;
  box.hidden = false;
  document.querySelector('.usageoffline').hidden = true;
  const time = (s) => (s < 90 ? Math.round(s) + ' s' : s < 5400 ? (s / 60).toFixed(1) + ' min' : (s / 3600).toFixed(1) + ' h');
  const money = (n) => '$' + (n < 0.1 ? n.toFixed(3) : n.toFixed(2));
  const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const fill = (name, rows, empty) => {
    const body = box.querySelector('[data-table=' + name + '] tbody'), columns = box.querySelectorAll('[data-table=' + name + '] th').length;
    body.textContent = '';
    for (const row of rows.length ? rows : [[empty]]) {
      const tr = document.createElement('tr');
      for (const v of row) { const td = document.createElement('td'); td.textContent = v; if (!rows.length) td.colSpan = columns; tr.append(td); }
      body.append(tr);
    }
  };
  async function show() {
    let u;
    try { u = await (await fetch('/api/usage', { headers: { 'x-helper-token': H.token } })).json(); } catch { return; }
    const t = u.total;
    box.querySelector('.usagetotal').textContent = t.pods ? t.pods + (t.pods === 1 ? ' pod' : ' pods') + ', ' + time(t.seconds) + ' rented, about ' + money(t.cost) + '. Lesson steps ran for ' + time(t.stepSeconds) + ' of that.' : 'No pod has been rented from this workshop yet.';
    fill('pods', u.pods.map((p) => [when(p.start), (p.count > 1 ? p.count + ' x ' : '') + p.gpu, money(p.perHr), time(p.seconds) + (p.running ? ' (running)' : p.estimated ? ' (at most)' : ''), money(p.cost), p.steps + ' in ' + time(p.stepSeconds)]), 'Nothing yet.');
    fill('lessons', u.lessons.map((l) => [l.lesson.replace('module-', 'Module '), String(l.steps), String(l.failed), time(l.seconds), money(l.cost)]), 'No step has been run yet.');
    fill('ssh', u.ssh.map((c) => [c.computer, String(c.connects), String(c.failed), time(c.seconds), when(c.last)]), 'No computer has been connected to yet.');
  }
  show(); setInterval(show, 10000);
})();

// usage.mjs: what the lessons used (.local/usage.jsonl, one line per event, kept on this PC). RunPod pods from start to removal, lesson
// steps run over SSH, and connections to the learner's own SSH computers. Costs are estimates: the hourly price shown at rent time x time.
import fs from 'node:fs';
import path from 'node:path';

const fileOf = (dir) => path.join(dir, 'usage.jsonl');
/** Never throws: a lesson or the removal of a pod must not fail because the log could not be written. */
export function note(dir, event) {
  try { fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(fileOf(dir), JSON.stringify({ at: Date.now(), ...event }) + '\n'); } catch { /* not logged */ }
}
const events = (dir) => {
  let text = '';
  try { text = fs.readFileSync(fileOf(dir), 'utf8'); } catch { return []; }
  return text.split('\n').flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
};

export function summary(dir, now = Date.now()) {
  const pods = new Map(), lessons = new Map(), ssh = new Map();
  for (const e of events(dir)) {
    if (e.kind === 'pod') pods.set(e.id, { gpu: e.gpu, count: e.count, perHr: e.perHr, start: e.at, end: null, estimated: false, steps: 0, stepSeconds: 0 });
    else if (e.kind === 'pod-end') { const p = pods.get(e.id); if (p && !p.end) Object.assign(p, { end: e.end || e.at, estimated: !!e.estimated }); }
    else if (e.kind === 'step') {
      const l = lessons.get(e.lesson) || { lesson: e.lesson, steps: 0, failed: 0, seconds: 0, cost: 0 };
      const p = pods.get(e.podId);
      l.steps++; l.seconds += e.seconds; if (!e.ok) l.failed++;
      if (p) { p.steps++; p.stepSeconds += e.seconds; l.cost += (e.seconds / 3600) * p.perHr; }
      lessons.set(e.lesson, l);
    } else if (e.kind === 'ssh') {
      const c = ssh.get(e.computer) || { computer: e.computer, connects: 0, failed: 0, seconds: 0, last: 0 };
      c.connects++; c.seconds += e.seconds; c.last = e.at; if (!e.ok) c.failed++;
      ssh.set(e.computer, c);
    }
  }
  const list = [...pods.values()].map((p) => { const seconds = Math.max(0, ((p.end || now) - p.start) / 1000); return { ...p, running: !p.end, seconds, cost: (seconds / 3600) * p.perHr }; }).reverse();
  const sum = (a, k) => a.reduce((n, x) => n + x[k], 0);
  return {
    pods: list, lessons: [...lessons.values()].sort((a, b) => a.lesson.localeCompare(b.lesson)), ssh: [...ssh.values()],
    total: { pods: list.length, seconds: sum(list, 'seconds'), cost: sum(list, 'cost'), stepSeconds: sum(list, 'stepSeconds') },
  };
}

// pods.mjs: which RunPod pod a lesson rents (.local/pods.json). Same design as local-ai-learning, with one choice for the one-GPU lessons and
// one for the two-GPU lesson. "auto" is the cheapest GPU that holds the chosen model; the learner's own pods name a GPU, how many, for how
// long and the most to pay. Nothing here talks to RunPod or rents anything.
import fs from 'node:fs';
import path from 'node:path';

export const MINUTES = [30, 60, 120];
export const COUNTS = [1, 2, 4, 8];
export const ROLES = { single: { count: 1 }, multi: { count: 2 } }; // the GPUs a lesson needs

const fileOf = (dir) => path.join(dir, 'pods.json');
const fits = (pod, role) => pod.count >= ROLES[role].count;
export function loadPods(dir) {
  let d = {};
  try { d = JSON.parse(fs.readFileSync(fileOf(dir), 'utf8')); } catch { /* nothing saved: the default */ }
  const own = Array.isArray(d.own) ? d.own : [];
  const chosen = Object.fromEntries(Object.keys(ROLES).map((r) => [r, own.some((p) => p.id === d.chosen?.[r] && fits(p, r)) ? d.chosen[r] : 'auto']));
  return { chosen, minutes: MINUTES.includes(d.minutes) ? d.minutes : 60, own };
}
const save = (dir, data) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(fileOf(dir), JSON.stringify(data, null, 2)); };

export function choosePod(dir, role, id) {
  const d = loadPods(dir);
  if (!ROLES[role] || (id !== 'auto' && !d.own.some((p) => p.id === id && fits(p, role)))) throw new Error('Choose one of the listed pods.');
  save(dir, { ...d, chosen: { ...d.chosen, [role]: id } });
}
export function setMinutes(dir, minutes) {
  if (!MINUTES.includes(minutes)) throw new Error('Choose how long the pod may live.');
  save(dir, { ...loadPods(dir), minutes });
}
export function addPod(dir, pod) {
  const d = loadPods(dir);
  const name = String(pod?.name || '').trim(), gpu = String(pod?.gpu || '').trim(), gpuName = String(pod?.gpuName || '').trim();
  const count = Number(pod?.count), minutes = Number(pod?.minutes), maxPerHr = Number(pod?.maxPerHr);
  if (!name || name.length > 40) throw new Error('Give the pod a name of up to 40 characters.');
  if (!gpu || gpu.length > 100) throw new Error('Pick a GPU from the list.');
  if (!COUNTS.includes(count)) throw new Error('Choose how many GPUs.');
  if (!MINUTES.includes(minutes)) throw new Error('Choose how long the pod may live.');
  if (!(maxPerHr > 0 && maxPerHr <= 200)) throw new Error('Give the most you will pay an hour, in dollars.');
  if (d.own.some((p) => p.name === name)) throw new Error(`A pod named ${name} is already in the list.`);
  const id = `pod:${Date.now().toString(36)}`;
  save(dir, { ...d, own: [...d.own, { id, name, gpu, gpuName: gpuName.slice(0, 60) || gpu, count, minutes, maxPerHr }] });
}
export function removePod(dir, id) {
  const d = loadPods(dir);
  save(dir, { ...d, own: d.own.filter((p) => p.id !== id) }); // a removed pod that was chosen reads as "auto" again
}

/** What a lesson would rent now, from RunPod's offers (cheapest first). `problem` says why nothing may be rented; it is never swapped for another. */
export function planPod(dir, role, offers, model) {
  if (!ROLES[role]) throw new Error('Unknown lesson.');
  const d = loadPods(dir), mine = d.own.find((p) => p.id === d.chosen[role]), need = ROLES[role].count;
  // every GPU must hold the model by itself: the lessons also serve it on one
  if (!mine) {
    const o = offers.find((x) => x.memory >= model.podGb);
    if (!o) return { name: 'Cheapest that fits', minutes: d.minutes, problem: `No GPU of ${model.podGb} GB or more is free now. Try later.` };
    return { name: 'Cheapest that fits', gpu: o.id, gpuName: o.name, count: need, memory: o.memory, minutes: d.minutes, perHr: o.perHr * need, problem: '' };
  }
  const o = offers.find((x) => x.id === mine.gpu);
  const plan = { name: mine.name, gpu: mine.gpu, gpuName: mine.gpuName, count: mine.count, minutes: mine.minutes, problem: '' };
  if (!o) return { ...plan, problem: `${mine.gpuName} is not free now. Try later, or choose another pod on Get set up.` };
  plan.memory = o.memory;
  plan.perHr = o.perHr * mine.count;
  if (plan.perHr > mine.maxPerHr + 0.001) plan.problem = `It costs $${plan.perHr.toFixed(2)} an hour now, above your limit of $${mine.maxPerHr.toFixed(2)}.`;
  else if (o.memory < model.podGb) plan.problem = `${model.name} needs ${model.podGb} GB of GPU memory and each of these GPUs has ${o.memory} GB.`;
  return plan;
}

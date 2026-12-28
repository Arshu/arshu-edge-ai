// models.mjs: the models the lessons can use, the learner's own ones, and the choice (.local/model.json). The twin of local-ai-learning's
// models.mjs: same file, same calls. vLLM takes a Hugging Face repository name, not one .gguf file, and Module 5 also needs a small model.
// The lesson text is written for the defaults; a step that runs gets the chosen names in place of them.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'Qwen/Qwen2.5-1.5B-Instruct';    // the main model in the lessons' commands
const SMALL = 'Qwen/Qwen2.5-0.5B-Instruct';   // the small model of Module 5

// bytes: the weights' size. gpuGb: the GPU memory to serve it. podGb: the smallest rented GPU to offer.
const builtIn = (id, name, bytes, gpuGb, about) => ({ id, name, bytes, gpuGb, podGb: gpuGb, about });
export const MODELS = [
  builtIn('0.5b', SMALL, 988097824, 8, 'Smallest: the second model of Module 5.'),
  builtIn('1.5b', BASE, 3086673312, 8, 'The default, which the lesson text describes.'),
  builtIn('3b', 'Qwen/Qwen2.5-3B-Instruct', 6167000000, 16, 'Larger: needs a 16 GB GPU.'),
  builtIn('7b', 'Qwen/Qwen2.5-7B-Instruct', 15231000000, 24, 'Largest built in: needs a 24 GB GPU.'),
];

// The name goes into bash commands and Python, so nothing but these characters gets through.
const PART = '[A-Za-z0-9][A-Za-z0-9._-]*';
const NAME = new RegExp(`^(?:https://huggingface\\.co/)?(${PART}/${PART})/?$`);

const fileOf = (dir) => path.join(dir, 'model.json');
const load = (dir) => { try { return JSON.parse(fs.readFileSync(fileOf(dir), 'utf8')); } catch { return {}; } };
const save = (dir, data) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(fileOf(dir), JSON.stringify(data, null, 2)); };

/** A model of the learner's own, from its saved name and size. */
function custom({ name, bytes }) {
  if (!NAME.test(name || '') || !(bytes > 0)) return null;
  const gpuGb = Math.max(8, Math.ceil(bytes / 2 ** 30 * 1.25 + 3));
  return { id: `own:${name}`, name, bytes, own: true, gpuGb, podGb: gpuGb,
    about: /^Qwen\//.test(name) ? 'Your own model.' : "Your own model. Module 5's agent step is written for Qwen's tool calls and may fail with it." };
}

export const allModels = (dir) => [...MODELS, ...(load(dir).own || []).map(custom).filter(Boolean)];

const pick = (dir, id, base) => { const all = allModels(dir); return all.find((x) => x.id === id) || all.find((x) => x.name === base); };
export const chosenModel = (dir) => pick(dir, load(dir).id, BASE);
export const smallModel = (dir) => pick(dir, load(dir).small, SMALL);

export function chooseModel(dir, id, key = 'id') {
  if (!allModels(dir).some((m) => m.id === id)) throw new Error('Choose one of the listed models.');
  save(dir, { ...load(dir), [key]: id });
}

/** Adds a model from its Hugging Face name or address. Asks Hugging Face for the size of the weights; downloads nothing. */
export async function addModel(dir, address) {
  const name = NAME.exec(String(address || '').trim())?.[1];
  if (!name) throw new Error('Give the model as owner/name, or its address: https://huggingface.co/owner/name');
  if (allModels(dir).some((m) => m.name === name)) throw new Error(`${name} is already in the list.`);
  const r = await fetch(`https://huggingface.co/api/models/${name}?blobs=true`, { signal: AbortSignal.timeout(30000) });
  if (r.status === 401 || r.status === 403 || r.status === 404) throw new Error('Hugging Face has no open model of that name.');
  if (!r.ok) throw new Error(`Hugging Face answered ${r.status} for that model.`);
  const info = await r.json();
  if (info.gated) throw new Error('That model needs a Hugging Face sign-in or licence approval, which the steps cannot give. Choose an open one.');
  const bytes = (info.siblings || []).filter((f) => f.rfilename.endsWith('.safetensors')).reduce((n, f) => n + (f.size || 0), 0);
  if (!(bytes > 1e6)) throw new Error('That model has no .safetensors weights, which vLLM needs.');
  const data = load(dir);
  save(dir, { ...data, own: [...(data.own || []), { name, bytes }] });
}

export function removeModel(dir, id) {
  const data = load(dir);
  save(dir, { id: data.id === id ? undefined : data.id, small: data.small === id ? undefined : data.small, own: (data.own || []).filter((x) => custom(x)?.id !== id) });
}

export function withModel(text, main, small) {
  if (typeof text !== 'string') return text;
  // one pass, so a main model that is the default small one is not replaced again
  return text.replace(/Qwen\/Qwen2\.5-(1\.5B|0\.5B)-Instruct/g, (_, size) => (size === '1.5B' ? main.name : small.name));
}

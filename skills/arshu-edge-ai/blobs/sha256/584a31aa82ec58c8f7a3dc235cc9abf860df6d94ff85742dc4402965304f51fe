// prepare.mjs: what a brand-new rented pod needs before a lesson's steps can run.
//
// A pod starts empty, and each lesson may be done on a pod of its own. The lessons assume what the earlier ones built (the Python environment from
// Module 1, vLLM from Module 2, the benchmark tool and text file from Module 3). On a new pod the helper first runs these scripts, which install
// only what is missing, so they are quick when the pod already has it. On your own server or Ubuntu on this PC you did those modules yourself,
// so nothing is prepared there. Module 1 builds the environment itself, so it needs no preparation.

const BASE = `mkdir -p "$HOME/nvl"; cd "$HOME/nvl"
[ -d venv ] || python3 -m venv venv
. venv/bin/activate
command -v uv > /dev/null || pip install --quiet uv
echo "environment ready"`;

const VLLM = `python -c "import vllm" 2> /dev/null || { echo "installing vLLM (a few minutes)"; uv pip install --quiet vllm; }
echo "vLLM ready"`;

const BENCH = `python -c "import llama_benchy" 2> /dev/null || uv pip install --quiet llama-benchy
mkdir -p bench; [ -s bench/text.txt ] || cat /usr/share/common-licenses/* > bench/text.txt
echo "benchmark tool and text ready"`;

const ROUTER = `command -v litellm > /dev/null || uv pip install --quiet "litellm[proxy]"
echo "router ready"`;

const SCRIPTS = {
  'module-2': [BASE],
  'module-3': [BASE, VLLM, BENCH],
  'module-4': [BASE, VLLM, BENCH],
  'module-5': [BASE, VLLM, ROUTER],
};

/** The shell text that prepares a new pod for this lesson, or null when it needs none. */
export function prepareScript(lesson) {
  return SCRIPTS[lesson] ? SCRIPTS[lesson].join('\n') : null;
}

# Module 4: One GPU or two?

A second GPU sounds like double the speed. It is not that simple, and the reason is worth understanding before you pay for it. In this module you run the same test on the same machine twice, once on one GPU and once on two with **tensor parallelism**, and compare.

```text
one GPU                      two GPUs, tensor parallel
 every layer in one place     each layer split in two halves
 [ GPU 0 ]                    [ GPU 0 ] <== exchange partial results ==> [ GPU 1 ]
```

**Tensor parallelism** cuts every layer's weights across the GPUs. Each GPU does half of the arithmetic for every layer, and after each layer the GPUs swap their partial results over the link between them. You gain memory (a bigger model, or a bigger cache, fits) and sometimes speed. You pay for the swapping.

This module needs a server with **two or more NVIDIA GPUs**, and the environment, text file and tool from Modules 1 to 3.

**The pod:** a new pod starts empty, so the helper first prepares it with what this module builds on (the environment from Module 1 and the packages from the earlier modules). Only what is missing is installed, and the steps are shown as they run.

## 1. Check the machine

How many GPUs does it have, and how are they connected?

```bash
nvidia-smi -L
nvidia-smi topo -m
```

`topo -m` prints a matrix of how each pair of GPUs is linked: `NV1`, `NV2` and so on mean a fast NVLink; `PIX`, `PXB`, `PHB` and `NODE` mean the slower PCIe bus. The link speed decides how costly the swapping is. If you see only one GPU, stop here: this module cannot run on this machine.

## 2. Make the test repeatable

One small script runs a complete test case: start a server on the GPUs you choose, wait for it, run the benchmark, save the result, stop the server. Writing it once makes the two runs identical except for the thing you change.

```bash
cat > "$HOME/nvl/case.sh" << 'SCRIPT'
#!/usr/bin/env bash
# usage: case.sh <name> <gpus, e.g. 0 or 0,1> <tensor parallel size>
set -u
cd "$HOME/nvl"; . venv/bin/activate
name=$1; gpus=$2; tp=$3
export VLLM_USE_FLASHINFER_SAMPLER=0
CUDA_VISIBLE_DEVICES=$gpus nohup vllm serve Qwen/Qwen2.5-1.5B-Instruct --max-model-len 4096 --gpu-memory-utilization 0.85 --tensor-parallel-size "$tp" --host 127.0.0.1 --port 8000 > "serve-$name.log" 2>&1 &
pid=$!
if ! timeout 900 bash -c 'until curl -sf http://127.0.0.1:8000/health > /dev/null; do kill -0 '"$pid"' 2> /dev/null || exit 1; sleep 3; done'; then echo "$name: the server did not start; see serve-$name.log"; exit 1; fi
llama-benchy --base-url http://127.0.0.1:8000/v1 --model Qwen/Qwen2.5-1.5B-Instruct --book-url http://127.0.0.1:8010/text.txt --pp 512 --tg 64 --runs 2 --concurrency 1 4 8 --skip-coherence --format json --save-result "result-$name.json" > "bench-$name.log" 2>&1
kill "$pid"; sleep 8
if [ ! -s "result-$name.json" ]; then echo "$name: the benchmark left no result; see bench-$name.log"; exit 1; fi
echo "$name: done, result-$name.json"
SCRIPT
chmod +x "$HOME/nvl/case.sh"
```

The benchmark reads its text from the small file server of Module 3. Start it if it is not running:

```bash
cd "$HOME/nvl"
curl -sf http://127.0.0.1:8010/text.txt > /dev/null || { nohup python3 -m http.server 8010 --bind 127.0.0.1 --directory bench > textserver.log 2>&1 & echo $! > textserver.pid; sleep 2; }
curl -s -o /dev/null -w "text file server: HTTP %{http_code}\n" http://127.0.0.1:8010/text.txt
```

## 3. The baseline: one GPU

```bash
"$HOME/nvl/case.sh" one-gpu 0 1
```

`0` is the GPU to use, `1` is the tensor-parallel size: no splitting.

## 4. The same test on two GPUs

```bash
"$HOME/nvl/case.sh" two-gpus 0,1 2
```

`0,1` offers both GPUs and `2` splits every layer across them. While it loads, vLLM sets up the communication between the GPUs.

If the server does not start, the log (`serve-two-gpus.log`) usually stops right after the lines about NCCL, the library that connects the GPUs. That means the two GPUs cannot exchange data on this machine: some rented containers block direct GPU-to-GPU access, or the link is too slow to set up in time. It is a property of the machine, not of your commands, and it is itself an answer to the question this module asks: a second GPU is worth only what the connection between them allows.

## 5. Look at what changed in the server

The log of the two-GPU run shows the splitting and the communication library it used:

```bash
grep -iE "tensor.parallel|tp=|nccl|world size" "$HOME/nvl/serve-two-gpus.log" | head -6 | cut -c1-200
```

## 6. Compare the two results

This reads both result files and prints them side by side, with the change in percent. For the first three rows a positive change is better; for the wait for the first response, a negative change is better:

```bash
cat > "$HOME/nvl/compare.py" << 'PY'
import json, os
home = os.path.expanduser('~/nvl')

def mean(v):
    return v['mean'] if isinstance(v, dict) else v

def load(name):
    with open(f'{home}/result-{name}.json') as f:
        return {b['concurrency']: b for b in json.load(f)['benchmarks']}

one, two = load('one-gpu'), load('two-gpus')
rows = [('reading, tokens/s (total)', 'pp_throughput', True),
        ('writing, tokens/s (total)', 'tg_throughput', True),
        ('writing, tokens/s per request', 'tg_req_throughput', True),
        ('wait for first response, ms', 'ttfr', False)]
for c in sorted(one):
    if c not in two:
        continue
    print(f'--- {c} request(s) at once')
    print(f"{'':<34}{'one GPU':>12}{'two GPUs':>12}{'change':>9}")
    for label, key, higher_is_better in rows:
        a, b = mean(one[c][key]), mean(two[c][key])
        print(f'{label:<34}{a:>12.1f}{b:>12.1f}{(b / a - 1) * 100:>8.0f}%')
PY
. "$HOME/nvl/venv/bin/activate"
python "$HOME/nvl/compare.py"
```

## 7. Stop what you started

```bash
cd "$HOME/nvl"
kill "$(cat textserver.pid)" 2> /dev/null
sleep 2
nvidia-smi --query-gpu=index,memory.used --format=csv,noheader
```

## What you learned

- what tensor parallelism does, what it costs and what it buys
- how to run two test cases that differ in exactly one setting, and compare them fairly
- how to read the machine's GPU links, and why they matter
- that a second GPU is a decision about memory and speed, not a doubling

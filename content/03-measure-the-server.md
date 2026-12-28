# Module 3: Measure the server

A server that answers one request is a demo. A server that answers many requests at once, with a known speed, is a service. In this module you put load on the vLLM server from Module 2, watch the GPU while it works, and read three numbers that describe any model server: how fast it **reads** a prompt, how fast it **writes** an answer, and how long a caller **waits for the first word**.

```text
load generator  ---- 1, 2, 4, 8 requests at once ---->  vLLM  ---->  GPU
      |                                                                 |
 results table                                          nvidia-smi samples once a second
```

All steps run on the server (the rented pod), in the environment from Module 1.

**The pod:** a new pod starts empty, so the helper first prepares it with what this module builds on (the environment from Module 1 and the packages from the earlier modules). Only what is missing is installed, and the steps are shown as they run.

## 1. Install the benchmark tool

`llama-benchy` sends requests to any server that speaks the OpenAI-style API and reports speeds in the same terms as `llama-bench`, so the two can be compared.

```bash
cd "$HOME/nvl"
. venv/bin/activate
uv pip install --quiet llama-benchy
llama-benchy --version
```

## 2. Give it text to read

The tool builds its prompts from a long text. By default it downloads a book from the internet, which makes a measurement depend on a website. Here it reads a file you make yourself from the licence texts that ship with Linux, served from this machine on a second port:

```bash
cd "$HOME/nvl"
mkdir -p bench
cat /usr/share/common-licenses/* > bench/text.txt
wc -c bench/text.txt
nohup python -m http.server 8010 --bind 127.0.0.1 --directory bench > textserver.log 2>&1 &
echo $! > textserver.pid
```

## 3. Start the model server

The same command as in Module 2, in the background, with its process number saved:

```bash
cd "$HOME/nvl"
. venv/bin/activate
VLLM_USE_FLASHINFER_SAMPLER=0 nohup vllm serve Qwen/Qwen2.5-1.5B-Instruct --max-model-len 4096 --gpu-memory-utilization 0.85 --host 127.0.0.1 --port 8000 > vllm.log 2>&1 &
echo $! > vllm.pid
```

Wait until it is ready (it gives up early if the server process dies):

```bash
timeout 600 bash -c 'until curl -sf http://127.0.0.1:8000/health > /dev/null; do kill -0 "$(cat "$HOME/nvl/vllm.pid")" 2> /dev/null || { echo "The server stopped. Read the end of vllm.log."; exit 1; }; sleep 3; done'; echo "exit code $?"
```

## 4. Start watching the GPU

`nvidia-smi` can sample the GPU every second. This starts a sampler in the background that writes load, memory and power to a file, so you can look at the whole run afterwards:

```bash
cd "$HOME/nvl"
nohup nvidia-smi --query-gpu=utilization.gpu,memory.used,power.draw --format=csv,noheader,nounits -l 1 > gpu.csv 2> /dev/null &
echo $! > monitor.pid
echo "sampling, process $(cat monitor.pid)"
```

## 5. Run the benchmark

Each test sends prompts of 512 tokens and asks for 64 tokens back, twice per level (`--runs 2`), with 1, 2, 4 and then 8 requests at the same time (`--concurrency`):

```bash
cd "$HOME/nvl"
. venv/bin/activate
llama-benchy --base-url http://127.0.0.1:8000/v1 --model Qwen/Qwen2.5-1.5B-Instruct --book-url http://127.0.0.1:8010/text.txt --pp 512 --tg 64 --runs 2 --concurrency 1 2 4 8 --skip-coherence > bench.log 2>&1
tail -16 bench.log
grep -q "(c8)" bench.log
```

The rows named `pp512` describe reading, the rows named `tg64` describe writing, and `(c4)` means four requests at once. In the table:

- `t/s (total)` is what the server delivers to everyone together,
- `t/s (req)` is what each single request experiences,
- `ttfr (ms)` is the time to the first response, the wait before the first word.

## 6. Stop watching and read the GPU's side

```bash
cd "$HOME/nvl"
kill "$(cat monitor.pid)"
echo "samples: $(wc -l < gpu.csv)"
awk -F', ' 'BEGIN { u = m = p = 0 } { if ($1 > u) u = $1; if ($2 > m) m = $2; if ($3 > p) p = $3 } END { print "peak GPU load " u " %, peak memory " m " MiB, peak power " p " W" }' gpu.csv
```

Compare with the results table: when the load generator was running, the GPU was busy; the peak power is how hard it was working.

## 7. Stop everything you started

Stop the model server and the text server by their saved process numbers, then check that the memory is free:

```bash
cd "$HOME/nvl"
kill "$(cat vllm.pid)" "$(cat textserver.pid)"
sleep 8
nvidia-smi --query-gpu=memory.used --format=csv,noheader
```

## What you learned

- how to put a controlled load on a model server and read prompt speed, generation speed and time to first response
- how to sample the GPU during the run and read its peak load, memory and power
- why total throughput and per-request speed are different numbers, and how they move as concurrency rises
- how to stop only the processes you started

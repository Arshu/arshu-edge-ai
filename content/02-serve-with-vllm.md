# Module 2: Serve a model with vLLM

You may have served a model on your own PC with `llama-server`. A real server has to answer many people at once, quickly. **vLLM** is a serving engine built for that: it keeps the model in GPU memory, packs many requests into the same pass over the GPU, and speaks the same chat API format as hosted AI services. In this module you start it on the server, wait until it is ready, talk to it, and shut it down cleanly.

```text
many callers          vLLM                         the GPU
  request 1  \                                    weights  (fixed)
  request 2   >--->  batches them together  --->  cache    (grows per request)
  request 3  /        one HTTP API                work space
```

All steps run on the server (the rented pod), in the folder and environment from Module 1.

**The pod:** a new pod starts empty, so the helper first prepares it with what this module builds on (the environment from Module 1 and the packages from the earlier modules). Only what is missing is installed, and the steps are shown as they run.

## 1. Install vLLM

Go to the work folder, switch on the environment and install. This is the largest download of the path (several gigabytes), so it takes a few minutes:

```bash
cd "$HOME/nvl"
. venv/bin/activate
uv pip install --quiet vllm
```

Check that it installed and which version you have:

```bash
python -c "import vllm; print('vllm', vllm.__version__)"
```

## 2. Choose a model that fits

A model's weights must fit in GPU memory, and so must a working area for every request being answered. The weights alone need roughly the number of parameters times the bytes per parameter. This module uses a small model with 1.5 billion parameters, stored at 2 bytes each:

```bash
python -c "print('weights about', 1.5e9 * 2 / 1e9, 'GB')"
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
```

If the weights are well below the GPU's memory, there is room left for the cache, which is what lets the server handle several requests at once.

## 3. Download the model

The server would download the model itself on first start, but doing it as a separate step lets you see the size and time it takes, and means the start in the next step is only loading:

```bash
. "$HOME/nvl/venv/bin/activate"
python -c "from huggingface_hub import snapshot_download; print(snapshot_download('Qwen/Qwen2.5-1.5B-Instruct'))"
du -sh "$HOME/.cache/huggingface"
```

## 4. Start the server

Start `vllm serve` in the background, so you can keep using this terminal. Its messages go to a log file, and its process number goes to a file so that you can stop exactly this server later:

```bash
cd "$HOME/nvl"
. venv/bin/activate
VLLM_USE_FLASHINFER_SAMPLER=0 nohup vllm serve Qwen/Qwen2.5-1.5B-Instruct --max-model-len 4096 --gpu-memory-utilization 0.85 --host 127.0.0.1 --port 8000 > vllm.log 2>&1 &
echo $! > vllm.pid
echo "started, process $(cat vllm.pid)"
```

`--max-model-len` is the longest conversation it will accept, and `--gpu-memory-utilization 0.85` lets it use at most 85 % of the GPU's memory for weights plus cache.

`VLLM_USE_FLASHINFER_SAMPLER=0` tells vLLM not to build an optional faster sampling kernel when it starts. That build needs a compiler whose CUDA version matches PyTorch's, and a rented server often has a different one; without the switch the start can fail with a `ninja` error in the log. The server works the same, only the sampling step is done by the standard kernel.

## 5. Wait until it is ready

Loading takes a minute or two. The server is ready when its health address answers. This command waits for that, for up to ten minutes, and gives up early with a message if the server process has died:

```bash
timeout 600 bash -c 'until curl -sf http://127.0.0.1:8000/health > /dev/null; do kill -0 "$(cat "$HOME/nvl/vllm.pid")" 2> /dev/null || { echo "The server stopped. Read the end of vllm.log."; exit 1; }; sleep 3; done'; echo "exit code $?"
```

Then read what the server decided about memory. These lines come from the log:

```bash
grep -iE "model weights|KV cache|concurrency" "$HOME/nvl/vllm.log" | head -6
```

The **KV cache** is the working memory kept for each request. The line about maximum concurrency tells you how many full-length conversations fit at once.

## 6. Talk to it

List the models the server offers. A tool written for a hosted chat service finds the name here:

```bash
curl -s http://127.0.0.1:8000/v1/models
```

Send a chat request:

```bash
curl -s http://127.0.0.1:8000/v1/chat/completions -H "Content-Type: application/json" -d '{"model": "Qwen/Qwen2.5-1.5B-Instruct", "messages": [{"role": "user", "content": "In one sentence, why serve a model instead of running it once?"}], "max_tokens": 80}'
```

Now ask for the answer as a stream, the way a chat window shows words as they are written (the lines that start with `data:` arrive one after another):

```bash
curl -sN http://127.0.0.1:8000/v1/chat/completions -H "Content-Type: application/json" -d '{"model": "Qwen/Qwen2.5-1.5B-Instruct", "messages": [{"role": "user", "content": "Count from one to five."}], "max_tokens": 40, "stream": true}' | head -8
```

## 7. Stop it and check the memory

Stop the server you started, using the process number saved earlier, then confirm that the GPU memory is free again:

```bash
kill "$(cat "$HOME/nvl/vllm.pid")"
sleep 8
nvidia-smi --query-gpu=memory.used --format=csv,noheader
```

## What you learned

- how to install and start vLLM, in the background, with a log and a process file
- how to wait for it with its health address and read its memory decisions from the log
- how to call it with the standard chat API, including streaming
- how to stop only the server you started and confirm the memory was released

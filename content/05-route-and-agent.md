# Module 5: Put a router and an agent in front

Real systems rarely send every request to one model. A small model answers easy questions cheaply and fast, a larger one handles the hard ones, and if one server goes down the others keep working. A **router** is the single address your applications call; it decides where each request goes. In this module you run two models, put the router **LiteLLM** in front of them, switch one off on purpose, and then let a small **agent** use the router to call a tool.

```text
your program / agent
        |
     router  (one address, port 4000)
     /     \
 small     larger
 model     model
 (8002)    (8000)
```

All steps run on the server (the rented pod), in the environment from Module 1. The two models share one GPU here, each with its own share of the memory.

**The pod:** a new pod starts empty, so the helper first prepares it with what this module builds on (the environment from Module 1 and the packages from the earlier modules). Only what is missing is installed, and the steps are shown as they run.

## 1. Install the router

```bash
cd "$HOME/nvl"
. venv/bin/activate
uv pip install --quiet "litellm[proxy]"
litellm --version
```

## 2. Start the larger model

This is the 1.5-billion-parameter model from Module 2, with two extra flags that let it answer with *tool calls*, which the agent needs. It may use 60 % of the GPU's memory. `--enforce-eager` skips an optimisation that needs extra memory, and the shorter `--max-model-len` makes the cache smaller: both make two models fit on one small GPU.

```bash
cd "$HOME/nvl"
. venv/bin/activate
VLLM_USE_FLASHINFER_SAMPLER=0 nohup vllm serve Qwen/Qwen2.5-1.5B-Instruct --max-model-len 2048 --gpu-memory-utilization 0.6 --enforce-eager --enable-auto-tool-choice --tool-call-parser hermes --host 127.0.0.1 --port 8000 > big.log 2>&1 &
echo $! > big.pid
timeout 600 bash -c 'until curl -sf http://127.0.0.1:8000/health > /dev/null; do kill -0 "$(cat "$HOME/nvl/big.pid")" 2> /dev/null || { echo "The server stopped. Read the end of big.log."; exit 1; }; sleep 3; done'; echo "exit code $?"
```

## 3. Start the smaller model

A 0.5-billion-parameter model on its own port, with 35 % of the GPU, and smaller batches so that its working memory stays small:

```bash
cd "$HOME/nvl"
. venv/bin/activate
VLLM_USE_FLASHINFER_SAMPLER=0 nohup vllm serve Qwen/Qwen2.5-0.5B-Instruct --max-model-len 2048 --gpu-memory-utilization 0.35 --max-num-batched-tokens 2048 --max-num-seqs 16 --enforce-eager --host 127.0.0.1 --port 8002 > small.log 2>&1 &
echo $! > small.pid
timeout 600 bash -c 'until curl -sf http://127.0.0.1:8002/health > /dev/null; do kill -0 "$(cat "$HOME/nvl/small.pid")" 2> /dev/null || { echo "The server stopped. Read the end of small.log."; exit 1; }; sleep 3; done'; echo "exit code $?"
```

The two memory shares must add up to less than all of the GPU (here 0.6 + 0.35). If a start fails with a message about memory for the cache, lower the other server's share or raise this one's.

## 4. Describe the routes

The router reads a small configuration file. Each entry gives a **name** callers use, and where it really goes. The `master_key` is the password callers must send: the router refuses to start without one, so that nothing reaches your models without a key. It is a value for this exercise on a machine only you use; on a real server you would choose your own and keep it secret. Two entries share the name `assistant`: that makes it a group, and the router spreads requests across the group and retries on another member when one fails.

```bash
cat > "$HOME/nvl/litellm.yaml" << 'YAML'
model_list:
  - model_name: smart
    litellm_params: {model: openai/Qwen/Qwen2.5-1.5B-Instruct, api_base: "http://127.0.0.1:8000/v1", api_key: none}
  - model_name: fast
    litellm_params: {model: openai/Qwen/Qwen2.5-0.5B-Instruct, api_base: "http://127.0.0.1:8002/v1", api_key: none}
  - model_name: assistant
    litellm_params: {model: openai/Qwen/Qwen2.5-0.5B-Instruct, api_base: "http://127.0.0.1:8002/v1", api_key: none}
  - model_name: assistant
    litellm_params: {model: openai/Qwen/Qwen2.5-1.5B-Instruct, api_base: "http://127.0.0.1:8000/v1", api_key: none}
general_settings:
  master_key: sk-local-learning-key
router_settings:
  num_retries: 2
  allowed_fails: 1
  cooldown_time: 30
YAML
cat "$HOME/nvl/litellm.yaml" | head -4
```

## 5. Start the router

```bash
cd "$HOME/nvl"
. venv/bin/activate
nohup litellm --config litellm.yaml --host 127.0.0.1 --port 4000 > litellm.log 2>&1 &
echo $! > litellm.pid
timeout 180 bash -c 'until curl -sf http://127.0.0.1:4000/health/liveliness > /dev/null; do sleep 2; done'; echo "exit code $?"
```

## 6. Call the models through the router

One address, three names. Ask each the same thing. The router adds a header to its reply that says which model really answered:

```bash
python3 - << 'PY'
import json, urllib.request
for name in ("fast", "smart", "assistant"):
    body = {"model": name, "messages": [{"role": "user", "content": "Say hello in three words."}], "max_tokens": 20}
    req = urllib.request.Request("http://127.0.0.1:4000/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json", "Authorization": "Bearer sk-local-learning-key"})
    with urllib.request.urlopen(req, timeout=60) as r:
        text = json.load(r)["choices"][0]["message"]["content"]
        print(f"{name:<10} answered by {r.headers.get('x-litellm-model-name')} | {text}")
PY
```

## 7. Switch a model off on purpose

Stop the small model, then ask the `assistant` group six times. The router should notice that one member is gone and use the other, and the header shows which one answered:

```bash
kill "$(cat "$HOME/nvl/small.pid")"
sleep 8
python3 - << 'PY'
import json, urllib.request
for i in range(6):
    body = {"model": "assistant", "messages": [{"role": "user", "content": "Say hi."}], "max_tokens": 10}
    req = urllib.request.Request("http://127.0.0.1:4000/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json", "Authorization": "Bearer sk-local-learning-key"})
    with urllib.request.urlopen(req, timeout=120) as r:
        print(f"request {i + 1}: answered by {r.headers.get('x-litellm-model-name')} | {json.load(r)['choices'][0]['message']['content']}")
PY
```

## 8. Let an agent use a tool

An **agent** is a loop: ask the model, and if it answers with a request to use a tool, run the tool, give the result back, and ask again until it answers in words. This one has a single tool, a calculator. It calls the model through the router:

```bash
cat > "$HOME/nvl/agent.py" << 'PY'
import json, urllib.request

def ask(messages):
    body = {"model": "smart", "messages": messages, "max_tokens": 200,
            "tools": [{"type": "function", "function": {"name": "calculate", "description": "Evaluate an arithmetic expression such as 17 * 23",
                       "parameters": {"type": "object", "properties": {"expression": {"type": "string"}}, "required": ["expression"]}}}]}
    req = urllib.request.Request("http://127.0.0.1:4000/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json", "Authorization": "Bearer sk-local-learning-key"})
    return json.load(urllib.request.urlopen(req, timeout=120))["choices"][0]["message"]

def calculate(expression):
    if not all(c in "0123456789+-*/(). " for c in expression):
        return "refused: only digits and + - * / ( ) are allowed"
    return str(eval(expression))

messages = [{"role": "user", "content": "What is 17 times 23? Use the calculate tool."}]
for step in range(4):
    reply = ask(messages)
    messages.append(reply)
    if not reply.get("tool_calls"):
        print("answer:", reply["content"])
        break
    for call in reply["tool_calls"]:
        args = json.loads(call["function"]["arguments"])
        result = calculate(args["expression"])
        print("tool call:", call["function"]["name"], args, "->", result)
        messages.append({"role": "tool", "tool_call_id": call["id"], "content": result})
PY
. "$HOME/nvl/venv/bin/activate"
python "$HOME/nvl/agent.py"
```

## 9. Stop everything you started

```bash
cd "$HOME/nvl"
kill "$(cat litellm.pid)" "$(cat big.pid)" 2> /dev/null
sleep 8
nvidia-smi --query-gpu=memory.used --format=csv,noheader
```

## What you learned

- why a router sits in front of several models, and how a name can mean a group of servers
- how to give two models their own share of one GPU
- how a router keeps working when one backend is switched off
- what an agent is: a loop of model, tool call, tool result, model
- how to stop the router and both servers and confirm the memory is free

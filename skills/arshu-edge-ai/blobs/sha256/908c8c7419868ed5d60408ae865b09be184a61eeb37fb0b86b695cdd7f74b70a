---
name: arshu-edge-ai
description: Start the Edge AI Learning workshop (Modules 1 to 5, a GPU server). Starts its local helper, opens the lesson pages in the shared browser, and guides the learner through meeting a GPU server, serving a model with vLLM, measuring it, comparing one and two GPUs, and putting a router and an agent in front, on a rented NVIDIA RunPod pod.
---

# Edge AI Learning

A hands-on, self-paced workshop on **serving language models on a GPU server**. The lesson pages are served from the learner's own PC by a small local helper (`tools/helper.mjs`); the steps run over SSH on a GPU pod the learner rents from RunPod. You are the guide next to the learner: you start the pages, answer questions and help when a step fails. **The learner presses Run, never you.** Running a model on the learner's own GPU is the other workshop, `arshu-local-ai`.

The workspace is the folder the launcher was started from. Run every command from there. The helper is in one of two places: in a clone of the workshop's repository it is `tools/helper.mjs` of the workspace; when the launcher downloaded this skill, it is `tools/helper.mjs` beside this SKILL.md, with the lesson pages already built in `site/` beside it. Below, `<helper>` is that path.

**Analysis** (its own tab) totals what was used: each RunPod pod with its time and estimated cost, the steps run per lesson, and connections to saved SSH computers. It is kept in `.local/usage.jsonl`.

## 0. Ready

1. **Dependencies.** Node.js 20 or newer (`node --version`) and the OpenSSH client (`ssh`, `ssh-keygen`). If one is missing, tell the learner and stop. In a clone only: if `node_modules/marked` is missing, run `npm install --omit=dev`, and if `site/module-1.html` is missing, run `npm run build`.
2. **Start the helper in the background** (Bash tool with `run_in_background: true`): `node <helper>`. It prints one ready line, `workshop-helper ready: http://127.0.0.1:<port>/index.html`. Read it once for the port. If a helper of this workspace is already running, reuse it.
3. **Open the pages.** Load the browser skill (the session file's `browserSkill`, else `arshu-browser`) and drive **this session's** browser: its port is `cdp` in the session file (`.agent-session/session.json`, else `.arshu/arshu-launcher/session.json`), passed as `ARSHU_CDP` or `--cdp` on every call (without it the skill uses port 9222, which may be another session's). Start the cost bar (`costbar start`), then `open http://127.0.0.1:<port>/index.html --name arshu-edge-ai` (the workshop keeps one tab of its own).
4. **Tell the learner what comes next**, in two or three lines: **Get set up** (RunPod key, model, pod), then **Module 1**.

## Walkthrough and verification

The **Walkthrough** page records the introduction and Get set up, or runs the verification: it reads each lesson, predicts, shows a command, answers a question and checks the helper's safety rules. It never starts a pod; with a pod already running it also runs every step of the modules that pod can take (`tools/record.mjs`; recording needs `ffmpeg`). The **learner** presses the buttons.

## The workshop in one paragraph

Module 1 meets the server, 2 serves a model with vLLM, 3 measures it, 4 compares one and two GPUs, 5 puts a router and a tool-using agent in front. All run on a rented RunPod pod with NVIDIA GPUs (Module 4 needs two). **Get set up** holds the RunPod key, the model (and the small second model of Module 5), the pod to rent for one-GPU and two-GPU lessons (the cheapest that fits, or saved pods of the learner's own with a GPU, count, lifetime and price limit), and computers over SSH, which no lesson uses yet. At the top of each lesson the learner looks at the price, starts a pod and removes it. Before the first step of a module on a pod, the helper installs what the earlier modules would have.

## Rules

- **Money.** A pod costs money for as long as it exists. **Never press Start a pod, and never rent one by any other means, unless the user approves that test in this conversation** (GPU, price and time stated). Remind the learner to press Remove the pod. Only pods named `edge-ai-learning-...` belong to this workshop: never touch another.
- **Keys and logins.** Never enter, read, print or log the RunPod key or a password. Local state lives in `.local/` (ignored by git).
- **No secrets in files.** The build fails on an IP address or password-like value in files or pages.
- **Lesson text is the author's.** Do not rewrite lessons for the learner. If one is wrong, say so and propose a change; edit `content/` or `enhance/` only when asked, then `npm run build` and `npm run verify`.
- **Stuck on a step?** Read the step's output in the page. Say plainly what failed and what you tried; do not retry a deterministic error.

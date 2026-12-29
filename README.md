# Edge AI Learning

<!-- disclaimer:start v=2 ai -->
> [!WARNING]
> **Fully vibe engineered and verified.** This software was written entirely with an AI coding assistant, Claude, and verified in two ways. [Behaviour Verification](https://launcher.arshucs.com/Verification/behaviour-report.html) is the screen recordings made with the [C# Launcher](https://launcher.arshucs.com), listed in the Verification Index, and the tests that apply. [Structure Verification](https://launcher.arshucs.com/Verification/structure-report.html) is the shape, proof and function shape checks against a backing Lean4 implementation. It comes with no warranty (see the [0BSD License](https://launcher.arshucs.com/license.html)): use it at your own risk.
>
> **Verification index:** [Verification/README.md](Verification/README.md) lists 17 scenarios, all passed on 2026-12-28, run and recorded by the skill itself: the run 32 min 8 s, the clips 8 min 8 s (GIF 67.7 MB, MP4 31.9 MB).
>
> **Working today, not perfect.** Verified here means it passed the checks we wrote, on the dates shown. A requirement or a check may be missing or wrong, so the honest claim is that it works as far as we know today; it will improve as issues are found. Read the [verification report](https://launcher.arshucs.com/Verification/verification-report.html).
>
> **Contributing:** code contributions are not accepted; see [Contributing](#contributing).
<!-- disclaimer:end -->

Learn to serve a language model on a GPU server: meet the server, serve with vLLM, measure it, compare one and two GPUs, and put a
router and an agent in front. Each step asks you to guess what will happen, shows the command, explains why it is there, and checks what
you learned. Read it online at <https://edgeai.arshucs.com>, or let your AI assistant teach it with the
[Arshu Launcher](https://launcher.arshucs.com). It is the server-side companion of
[Local AI Learning](https://localai.arshucs.com), which runs a model on your own GPU.

The steps run on a rented [RunPod](https://www.runpod.io) pod with NVIDIA GPUs. **A pod costs money for as long as it exists.** Intel
over SSH is planned.

## See it run

The recordings show the pages being read and checked, and every lesson step of Modules 1 to 5 being run on rented RunPod pods.

![A recording of the workshop: the Introduction page, then Get set up listing the models and the pods](assets/edgeai-start.gif)

The workshop in the shared browser: the Introduction, then Get set up, where the model and the pod to rent are chosen. The skill records this itself. (12 s, 1.7 MB)

## What is in this repository

| Path | What |
|---|---|
| `content/` | the lesson text of Modules 1 to 5 (original, written for this project) |
| `enhance/` | predictions, explanations, warnings, questions, and which steps can run |
| `build/` | the builder (`build.mjs`), page scripts and styles, and the data files `lessons.json`, `about.json`, `event.json` |
| `tools/` | the local helper (`helper.mjs`), RunPod, saved pods, SSH, models and the recorder |
| `skills/arshu-edge-ai/` | the skill the launcher starts |
| `site/` | the generated pages |
| `index.html`, `CNAME`, `.nojekyll` | the website's landing page (GitHub Pages, <https://edgeai.arshucs.com>) |

## Use

Needs Node.js 20 or newer, the OpenSSH client, .NET 10, a RunPod API key (`RUNPOD_API_KEY`, or added on Get set up) and an AI
assistant. In PowerShell (the launcher downloads the skill from this repository; answer yes when it asks):

```
mkdir $HOME\EdgeAI -Force; cd $HOME\EdgeAI
iwr https://raw.githubusercontent.com/Arshu/ArshuLauncher/main/csharp/Tools/ArshuLauncher/runArshuLauncher.cs -OutFile runArshuLauncher.cs
dotnet run runArshuLauncher.cs -- --harness claude --skill arshu-edge-ai --newterminal
```

1. **Get set up:** the key, the model, the pod to rent, and (for later) computers over SSH.
2. **A lesson:** look at the price, press Start a pod twice, run the steps, remove the pod.
3. **Analysis:** the time and estimated cost of every pod, per lesson, and connections to your SSH computers.
4. **Walkthrough:** records the pages and checks them. It never rents; on a pod you already have running it also runs the lesson steps.

For development:

```
npm install
npm run build      # builds site/ and checks it
npm run skill      # copies site/ and tools/ into skills/arshu-edge-ai/ with skill.json
node tools/helper.mjs
```

`runPublish.bat` copies the last recorded run into `Verification/` and the website.

`tools/ssh.mjs`, `tools/runpod.mjs`, `build/sshconn.js` and `build/style.css` come from Local AI Learning's files, with the same
`.local/` files (`runpod.json`, `model.json`, `ssh.json`) and API routes.

## The website is the skill, simulated

The published pages in `site/` are the ones the skill serves. With no helper behind them, `build/offline.js` stands in: Run replays the output a recorded
run printed (`build/replay.json`), a pod or server starts and stops in the browser tab only, and the fields that take a key or a password are locked.
After a new recorded run, `npm run capture` keeps what it printed (personal details replaced, and it stops if one is left), then `npm run build`.

## Reference and credit

The outline follows the **Intel SG AI Workshop 2026** by Chan, Malcolm Hao Xian:
<https://github.com/malcolmchanhaoxian/Intel-SG-Workshop-2026>. All lesson text here is original. NVIDIA and Intel are trademarks of
their owners; this project is not affiliated with or endorsed by them.

<!-- contributing:start v=1 ai -->
## Contributing

This is a free and open source project under the [0BSD License](LICENSE). You are free to use, share and change it, even in a paid service.

**Code contributions are not accepted.** Only the maintainer changes this repository.

If you want to change something:

1. **Fork** the repository and make the change in your fork.
2. Open an issue in this repository with a link to your fork, so others can find it. You can also use an issue to suggest a feature or report a problem.

Your fork may be used as a reference when the maintainer works on the issue (you will be credited in the release notes), but it will not be merged as it is. Contributions written by an LLM without your own review are not welcome.

Issues for bug fixes and fine-tuning are handled when time is available, so please be patient.
<!-- contributing:end -->

## License

0BSD, see `LICENSE`.

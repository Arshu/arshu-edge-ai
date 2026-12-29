# Edge AI Learning

<!-- disclaimer:start v=2 ai -->
> [!WARNING]
> **Fully vibe engineered and verified.** Written entirely with an AI coding assistant (Claude) and checked by [behaviour](https://launcher.arshucs.com/Verification/behaviour-report.html) and [structure](https://launcher.arshucs.com/Verification/structure-report.html) verification. No warranty ([0BSD](https://launcher.arshucs.com/license.html)): use at your own risk.
>
> **Verification index:** [Verification/README.md](Verification/README.md) lists 17 scenarios, all passed on 2026-12-28.
>
> **Working today, not perfect.** Verified means it passed our checks on the dates shown; a check may be missing or wrong. [Verification report](https://launcher.arshucs.com/Verification/verification-report.html).
<!-- disclaimer:end -->

Learn to serve a language model on a GPU server with vLLM: measure it, compare one and two GPUs, then add a router and an agent. The **Active Learning** companion of [Local AI Learning](https://localai.arshucs.com). Read it at <https://edgeai.arshucs.com>, or have your assistant teach it with the [Arshu Launcher](https://launcher.arshucs.com).

The steps run on a rented [RunPod](https://www.runpod.io) NVIDIA pod, which **costs money for as long as it exists**. Intel over SSH is planned.

## See it run

![A recording of the workshop: the Introduction page, then Get set up listing the models and the pods](assets/edgeai-start.gif)

The Introduction, then Get set up, where the model and pod are chosen.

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

Needs Node.js 20+, the OpenSSH client, .NET 10, a RunPod API key and Claude Code, Codex or pi (pass `--harness codex` or `pi`). In PowerShell (answer yes when the launcher asks):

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

The pages in `site/` are the ones the skill serves. Online, `build/offline.js` stands in: Run replays a recorded run (`build/replay.json`), and key and password fields are locked. After a new run: `npm run capture` (replaces personal details), then `npm run build`.

## Reference and credit

The outline follows the **Intel SG AI Workshop 2026** by Chan, Malcolm Hao Xian:
<https://github.com/malcolmchanhaoxian/Intel-SG-Workshop-2026>. All lesson text here is original. NVIDIA and Intel are trademarks of
their owners; this project is not affiliated with or endorsed by them.

<!-- contributing:start v=1 ai -->
## Contributing

Free and open source under the [0BSD License](LICENSE).

**Code contributions are not accepted.** To suggest a change, fork the repository and open an issue with a link to your fork; report problems and ideas there too. A fork may be used as a reference (you are credited in the release notes) but is not merged. Unreviewed LLM-written contributions are not welcome. Issues are handled when time is available.
<!-- contributing:end -->

## License

[0BSD](LICENSE) © 2026 Sridharan Srinivasan

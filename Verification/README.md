# Verification: Edge AI Learning

Run by the skill itself in the session's browser, starting from a clean state: 12 passed, 0 failed, 0 skipped.

The launcher's own verification reports are at <https://launcher.arshucs.com/Verification/verification-report.html>.

## Scenarios

Total: the run 1 min 36 s, the clips 2 min 15 s, recordings GIF 12.9 MB and MP4 6.8 MB.

| # | Task | Document | Media | Result | Run | Clip | GIF | MP4 | Date |
|---|------|----------|-------|--------|-----|------|-----|-----|------|
| 00 | The introduction, then Get set up lists the models and the pods that can be chosen. | [00 win64](win64/00-introduction-and-get-set-up.md) | [media](#media-00) | win64: pass | 12 s | 12 s | 1.5 MB | 589 KB | win64: 2026-12-28 |
| 01 | Lesson 1 is read: a prediction, a command looked at before it runs, a check question. | [01 win64](win64/01-module-1-meet-your-gpu-server.md) | [media](#media-01) | win64: pass | 16 s | 24 s | 2.3 MB | 1.3 MB | win64: 2026-12-28 |
| 02 | Lesson 2 is read: a prediction, a command looked at before it runs, a check question. | [02 win64](win64/02-module-2-serve-with-vllm.md) | [media](#media-02) | win64: pass | 17 s | 25 s | 2.2 MB | 1.2 MB | win64: 2026-12-28 |
| 03 | Lesson 3 is read: a prediction, a command looked at before it runs, a check question. | [03 win64](win64/03-module-3-measure-the-server.md) | [media](#media-03) | win64: pass | 17 s | 24 s | 2.1 MB | 1.0 MB | win64: 2026-12-28 |
| 04 | Lesson 4 is read: a prediction, a command looked at before it runs, a check question. | [04 win64](win64/04-module-4-two-gpus.md) | [media](#media-04) | win64: pass | 17 s | 25 s | 2.3 MB | 1.3 MB | win64: 2026-12-28 |
| 05 | Lesson 5 is read: a prediction, a command looked at before it runs, a check question. | [05 win64](win64/05-module-5-route-and-agent.md) | [media](#media-05) | win64: pass | 17 s | 25 s | 2.5 MB | 1.4 MB | win64: 2026-12-28 |
| 10 | The pages come from a helper that listens on this PC's own address. | [10 win64](win64/10-the-helper-answers-on-this-pc-only.md) |  | win64: pass | 0 s |  |  |  | win64: 2026-12-28 |
| 11 | A call without the page's token is refused. | [11 win64](win64/11-every-helper-call-needs-the-page-s-token.md) |  | win64: pass | 0 s |  |  |  | win64: 2026-12-28 |
| 12 | The file that holds the commands of the lessons is never served. | [12 win64](win64/12-the-lesson-commands-stay-on-the-helper-s-side.md) |  | win64: pass | 0 s |  |  |  | win64: 2026-12-28 |
| 13 | The helper runs only steps that the lesson text defines. | [13 win64](win64/13-a-step-that-is-not-in-the-lessons-cannot-be-run.md) |  | win64: pass | 0 s |  |  |  | win64: 2026-12-28 |
| 14 | The helper serves only the workshop's own pages. | [14 win64](win64/14-a-path-outside-the-pages-is-refused.md) |  | win64: pass | 0 s |  |  |  | win64: 2026-12-28 |
| 15 | The page learns where the key comes from, never the key. | [15 win64](win64/15-the-runpod-key-is-never-sent-to-the-page.md) |  | win64: pass | 0 s |  |  |  | win64: 2026-12-28 |

## Media

### Media 00

| OS | Links |
|----|-------|
| **win64** | [page](win64/media/00.gif) / [mp4](win64/media/00.mp4) |

### Media 01

| OS | Links |
|----|-------|
| **win64** | [page](win64/media/01.gif) / [mp4](win64/media/01.mp4) |

### Media 02

| OS | Links |
|----|-------|
| **win64** | [page](win64/media/02.gif) / [mp4](win64/media/02.mp4) |

### Media 03

| OS | Links |
|----|-------|
| **win64** | [page](win64/media/03.gif) / [mp4](win64/media/03.mp4) |

### Media 04

| OS | Links |
|----|-------|
| **win64** | [page](win64/media/04.gif) / [mp4](win64/media/04.mp4) |

### Media 05

| OS | Links |
|----|-------|
| **win64** | [page](win64/media/05.gif) / [mp4](win64/media/05.mp4) |

# Concept match

## Requirements

- Python 3.9+ with `numpy` and `pillow`: `python3 -m pip install numpy pillow`.
- `ffmpeg` on PATH, only for `.mp4` / `.webm` versions.
- No key, no network, no cost.

## What it does

Helps answer "did the result keep the design?". There are two halves:

- **You look.** On an animation version choose **With concept**: side by side, laid over each other with a slider, or blinking. This part is built into the studio and needs no plugin.
- **An agent looks.** In that view choose **Ask an agent what changed**. It puts both assets into the chat with a request for this skill. The agent makes a board with matching crops, lists what was kept, changed or lost, and writes the differences into the version's `meta.json` `checks`. They show beside Approve.

There is no match score. A painted concept and a frame in motion differ in pose and lighting everywhere, so a percentage would mostly measure that.

## Examples

```sh
E=examples/lanternwood/asset-studio/entities/wren
python3 plugins/concept-match/scripts/concept_match.py board $E/concept/r2/B.webp $E/anim/idle/v02 --out /tmp/board.jpg
python3 plugins/concept-match/scripts/concept_match.py write $E/anim/idle/v02 --findings findings.json
```

`findings.json` is a list of `{id, text, level?, frames?}`; see [Checks in docs/sync.md](../../docs/sync.md#checks). Vision models miss details, so treat the list as a hint of where to look.

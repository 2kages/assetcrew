---
name: concept-art
description: >-
  Generate concept art for a game in AssetCrew and put it where the studio shows it for review. Concept rounds with options A/B/C for a character, enemy, prop, building, map or UI part; refine an option (r1/A into r2) from a reference image; character turnaround sheets; a clean map or a UI part. Also files pictures you already have, or paint with your own image tool, as a round without an API key. Prefixes the game's style prompt, gates the prompt against the design system, records model, cost and prompt in round.json, never overwrites. Triggers: "make 3 concept options for", "concept art", "new concept round", "refine r1/A", "turnaround sheet", "redraw the map", "vẽ concept", "3 phương án", "làm lại concept".
---

# Concept art

Script: `scripts/concept_art.py` in this skill's folder. Python 3.9+ only; `ffmpeg` for contact sheets; `cwebp` (optional)
for exact crops.

```sh
concept_art() { python3 "<skill folder>/scripts/concept_art.py" "$@"; }
cd "<game repo>"
```
- The first line defines a shell function (bash and zsh). Define it again in every new shell.
- Outside the game repo, pass `--root <game repo>`.
- `<skill folder>` is the folder of this SKILL.md. The skill also works without the AssetCrew repo: files land at the
  layout paths in the game repo, and the check at the end is skipped when no studio runs. A key saved in the studio is
  found when `assetcrew` is on PATH or `ASSETCREW_DATA` is set; otherwise put the key in the environment.

## 1. Before you generate
- `concept_art rules`: the game's style prompt and its rules (from the studio API, else `asset-studio/design/design-system.yaml`).
- Write a **short** subject prompt: who / what, costume or shape idea, focal point. The script adds the style prompt and
  the framing (from the entity kind). Do not paste the rules into the prompt; check them on the output (step 3).
- Always run with `--dry-run` first: it prints every full prompt, the gate result, the target folder and the estimated cost.
- Key: `RUNWARE_API_KEY` in the environment, or saved in the studio (Settings > Plugins; read from
  `<studio data>/plugin-settings.json` when the env var is unset). Never print it or write it to a file.
- No key? A round can also come from pictures made elsewhere: see "Your own image tool" in step 2.

## 2. Generate
3 options for a character (one line per option; or `--n 3` for three seeds of the same prompt):
```sh
concept_art concept wren --prompt "Wren, the Lantern Witch: young witch, patched wide-brimmed hat, moth-wing cloak, lantern staff" \
   --option "hood instead of a hat" --option "a moth familiar on her shoulder" --option "older, grey braid"
```
Refine option A of round 1 into round 2 (keeps design, colors, backdrop; changes what the prompt says):
```sh
concept_art concept wren --prompt "Wren lifting the lantern staff high, brave smile" --ref r1/A --option "" --option "knee-length cloak"
```
Character turnaround sheet (front, 3/4, side, back) from the approved option:
```sh
concept_art concept wren --prompt "Wren, the Lantern Witch" --turnaround --n 1 --ref r2/B
```
New entity: give it a kind the project has and a name (writes `entity.json`). With another kind the script stops and names the project's kinds:
```sh
concept_art concept mossling --kind enemy --name "Mossling" --prompt "a small moss creature with a lantern-eating mouth"
```
Maps / UI parts have one file per id: a new id, or `--replace` on purpose (an approved one then waits for review again; pure edits: `--no-style`):
```sh
concept_art map mossbridge-hollow --ref asset-studio/maps/mossbridge-hollow.webp --no-style --replace \
   --prompt "Add a second lantern post beside the bridge; keep everything else exactly as in the image"
concept_art ui button/secondary --prompt "secondary button: dark wood plank with brass corners, no glow"
```
**Your own image tool, or pictures the person already has: no key, no cost.** If your own tool list has an image generator, you can
paint the options yourself. A tool the person pays for still counts as spending: ask first.
1. Run the `concept` command with `--dry-run`. It prints the full styled prompt of every option and needs no key.
2. Paint each printed prompt `[A]`, `[B]`… with your tool and save each picture outside the game folder. Give the tool the `--ref` picture too, if there is one.
3. Run the same command with one `--from-file` per option, in the order of the letters, instead of `--dry-run`. `--model` is the
   name of the tool that painted, as far as you know it:
```sh
concept_art concept wren --prompt "Wren, the Lantern Witch: young witch, patched hat" --option "hood" --option "grey braid" \
   --from-file /tmp/wren-hood.png --from-file /tmp/wren-braid.png --model "my image tool"
```
The files are copied as they are (PNG, WebP or JPEG, at most 50 MB) into the next free round, with their real pixel size. A copy of a
`--ref` picture is refused. `--prompt` is recorded with the style and framing in front, as in step 1; for a picture that was not
made from that text leave `--prompt` out, or add `--no-style --frame none` to record only your words. Maps and UI parts have no `--from-file`.

Output: `entities/<id>/concept/r<N+1>/<A|B|C>.webp` + `round.json` (`prompt`, `model`, `cost`, `note`, `time`, `refs`,
per-option seed / cost), or `maps/<id>.webp` + sidecar `maps/<id>.meta.json` (`model`, `cost`, `prompt`, `time`, `--note`), `ui/<group>/<name>.webp`.
Every paid call is logged in `<game>/asset-studio/costs.jsonl`, which the studio sums for its weekly spend (another file: `--cost-log <costs.jsonl>` or `ASSETCREW_COST_LOG`). A call without a known price is logged with `cost: null`: tell the person, because the sum leaves it out.

`INCOMPLETE` (exit code 4) means that some options failed. The ones that arrived are in the round under their own letters, and every
charge is in the log. The message names the missing options and how to continue. Never run the whole command again: that pays twice.

Models (`--model`, Runware, price per 1024 px image measured 2026-12-10): `default` FLUX 3 Klein $0.0024 (good painterly
look, edits with references ~$0.006–0.008), `fast` FLUX.2 Klein 9B $0.0013, `best` Nano Banana 2 $0.069 (strongest
design keeping), `nano-lite` $0.034, `seedream` Seedream 4.0 $0.03, `z-image` $0.0023, or any Runware model id.
`--provider openai|gemini` use `OPENAI_API_KEY` / `GEMINI_API_KEY`: written from the API docs, **untested live**; say so to the
person before you rely on them.

## 3. After you generate (do not skip)
- The script checks the studio lists the new round (`check ok`). `check FAILED` means the path does not match the layout.
- **Look at every option** against the printed rules and the prompt: `concept_art sheet <id> --out /tmp/sheet.jpg` makes one
  contact sheet (cells ≤ 640 px); resize anything else to ≤ 1280 px before reading it. Check: subject and idea match,
  backdrop and framing as asked, no text / logo / watermark / signature, the style's don'ts.
- A miss: say whether the prompt or the model caused it (the gate ran before, so you know what was asked), fix the prompt, run a new round. Never delete or
  overwrite a round the person may have seen.
- Tell the person what to review (entity, round, options) and what it cost. Agents never approve; review state is the
  person's (docs/sync.md).

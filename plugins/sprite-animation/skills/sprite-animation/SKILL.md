---
name: sprite-animation
description: >-
  Turn a character / prop image into a transparent, game-ready frame animation (idle loop, attack, walk, death) for AssetCrew — image-to-video on Runware or any mp4 you bring, chroma key, loop cut, feet anchor, quality gates, written as a new slot version with meta.json. Use for "animate this character", "make an idle / attack animation", "video to frames", "sprite animation from concept", "tách nền video", "làm hoạt ảnh idle", "animation cho nhân vật".
---

# Sprite animation: image → clip → transparent frames

Scripts are in this skill's `scripts/` folder: `animate.mjs` (Runware clip) and `video2frames.py` (`prep`, `scan`, `cut`, `check`). Full flags: `--help` on each. Needs Node 22+, python3 with numpy + pillow (`python3 -m pip install numpy pillow`), ffmpeg.
Key for generated clips: `RUNWARE_API_KEY` in the environment, or saved in the studio (Settings > Plugins; `animate.mjs` reads
`<studio data>/plugin-settings.json` when the env var is unset). Never print it or write it to a file. Installed without the AssetCrew repo, the script finds a saved key only when
`ASSETCREW_DATA` names the studio data folder; otherwise put the key in the environment.

Output goes where the studio reads it (`docs/sync.md`): `entities/<id>/anim/<slot>/v<NN>/0001.webp…` + `meta.json {fps, anchor, model, cost, note, prompt, loop, checks}`. Always a **new** version; the scripts refuse to write into a version that has files.

## 1. Start from a clean character image
- Use the **approved** concept pick, or better a sprite base made from it: one character, full body, side or three-quarter view, the pose the animation starts and ends in.
- Transparent PNG is best. A concept on a backdrop: add `--remove-bg` (Runware cut-out, $0.0006) or cut it out in the studio first. `--bg auto` (local key of a plain backdrop) only works when the backdrop colour is far from the character; check `first.png`.
- Key colour: `--key auto` tries magenta, green, blue in that order, takes the first one at most 0.5% of the character's pixels come close to, and prints the choice with the share per key. When none is free it takes the one the character has least of and says so: look at the cut frames for holes.

## 2. Prompt: one clip, idle then one action, back to the start
`animate.mjs` builds it from `--subject`, `--idle`, `--action`:
> {subject} stands on a flat solid pure {key colour} background. Locked-off static camera: no zoom, no pan, no cut. For the first 3 seconds {idle}. Then {action}. Then it returns to exactly the starting pose and holds still for the last second… Everything stays solid and sharp: no motion blur, no trails. The background stays flat pure {key colour} the whole time: no floor, no shadows, no particles, no effects, no text.

- Describe motion, not looks (the first frame carries the looks). Name what must stay still ("the base stays perfectly still") for towers / props.
- Actions that leave the body (arrows, sparks) go "out of the frame to the right"; put the character left of centre with `--x 0.4`.
- One 8 s clip gives two slots: idle (first ~3 s, looped) + the action. A 5 s idle-only clip gives a better idle loop.

## 3. Pick the model (measured on Runware, Dec 2026: one prop idle, same image and prompt, one run each)
| `--model` | price | result |
|---|---|---|
| `seedance-flash` | $0.068/s at 480p ($0.34 / 5 s) | clean edges, base stays put, natural cloth motion, crisp. |
| `wan3` | $0.05/s at 480p ($0.25 / 5 s) while Runware's 70% Wan discount lasts | as good as seedance-flash, seamless loop; the best value while discounted, check `--dry-run` / the pricing page. |
| `omni-flash` | $0.025/s at 360p | crisp but stiff (ribbons barely move); 9:16 / 16:9 only. |
| `grok-lite` (default) | $0.022/s at 480p ($0.13 / 6 s) | fast, first frame only, so no built-in loop point: cut the idle with `--crossfade 3` and let the seam gate decide. If a clip fails the gates after a retry, or needs one steady 10 s multi-action take, pass `--model seedance-flash` for that clip. |
| `h3-lite` | $0.0125/s at 480p (50% discount) | cheapest; in the test it added glows / halos the key cannot remove and the base drifted. Drafts. |

Check the weekly budget first if the machine has a budget tool. `--dry-run` prints the request and price without spending. The cost lands in `clip.json`, `meta.json` and the cost log: `<game>/asset-studio/costs.jsonl`, which the studio sums for its weekly spend (found from `--entity-dir`, the work folder or the current folder, else `<out>/costs.jsonl`; another file: `--costs <file.jsonl>` or `ASSETCREW_COST_LOG`).

```sh
node scripts/animate.mjs --image base.png --subject "A fox archer in a leaf cloak" \
  --idle "he breathes calmly and his tail sways" --action "he draws an arrow and shoots it out of the frame to the right" \
  --duration 8 --x 0.4 --out work/fennick-attack
```
Idle loops: a tool that pins both the first and the last frame to the same image gives a seamless loop by design (e.g. Grok CLI `reference_to_video` with `first_frame` = `last_frame`, 4 s, 720p, 1:1 canvas from `prep --size 720x720`; free on a Grok subscription). Cut it with `--slot idle=0-<end>:loop --loop-min <end - 0.6>`; if the seam gate fails, a shorter `--loop-min 1.5`-`2.5` with `--crossfade 3` usually passes.
The prompt names the colour of the first frame. Force one with `--key magenta|green|blue`. Another colour works as `--key '#rrggbb'`, passed to both `prep` / `animate.mjs` and `cut`: it is cut by colour distance, gets no spill removal (expect a coloured rim) and no halo check, so use it only when none of the three fits. With your own `--prompt`, name the colour the script printed.

**Interrupted run** (connection lost, terminal closed, download failed, no result after 20 min): the job is paid once it is sent, so never start it again. `animate.mjs` writes `<out>/job.json` before it sends the job; fetch the clip with
```sh
node scripts/animate.mjs --resume work/fennick-attack
```
It polls, downloads, logs the cost once and runs the `--cut` of the first run; it never sends a job. A new run into a folder with an unfetched job stops and says so.

Several actions in one clip (cheaper, and the slots share one scale): give each action a time window and make it return to the start pose between them, death last ("From 0 to 4 seconds: … From 4 to 7 seconds: … From 7 seconds to the end: …"), then cut each window with its own `--slot`. Describe hits as cartoon motion ("jolts backward as if shoved", "wobbles dizzily and flops over"), never "struck" / "hit hard": those words made the model paint blood splashes and floor stains. In a Dec 2026 A/B on the same prompt, `seedance-flash` kept scale and identity across a 10 s three-action clip; `grok-lite` zoomed in and turned the character around.
Action slots are cropped wider than idle, so the character comes out smaller: pass `--size` = 384 × (idle standing height / action standing height) so the standing pose matches idle (the scale gate checks it).

Any other video tool works too ("bring your own mp4"): make the clip on a flat magenta, green or blue background from the same first frame, then go to step 4.

## 4. Cut the slots
```sh
python3 scripts/video2frames.py scan work/fennick-attack/clip.mp4           # motion timeline: where the action starts / ends
python3 scripts/video2frames.py cut work/fennick-attack/clip.mp4 --fps 12 \
  --slot idle=0-3.1:loop --slot attack=3.1-8 \
  --entity-dir <game>/asset-studio/entities/fennick --meta work/fennick-attack/clip.json
```
- `:loop` searches the range for the frame pair that matches best and keeps the frames between them; `--crossfade 3` smooths a visible seam.
- All slots cut from one clip share one crop box, so scale and anchor match. Frames are ≤384 px on the long side (`--size`), webp q82.
- `--speck` drops loose background specks; set `--speck 0` to keep small fireflies / sparks that belong to the animation.

## 5. Quality gates (printed by `cut`, rerun any time with `check <version dir> [--loop]`)
`cut` also writes what is worth a look into `meta.json` `checks`: the studio shows it beside Approve, with the frames. For a version made before, or by another tool: `check <version dir> [--loop] --key <magenta|green|blue|none> --write`. A listed check is a question for the person, not a failure.

| gate | pass | when it fails |
|---|---|---|
| feet drift | foot point moves ≤ 4 px | feet slide or the camera moved: regenerate with "locked-off camera, feet stay planted". Walk cycles move the foot point by design: judge by eye. |
| loop seam | last→first step ≤ 2× the median step | try `--loop-min` / `--loop-max`, `--crossfade 3`, or a 5 s idle-only clip. |
| edges | key halo ≤ 2 % of edge px, ≤ 1 loose speck per frame | raise `--ramp` LO (e.g. `--ramp 50 120`), raise `--speck`; a glow baked into the clip cannot be keyed: regenerate. |
| scale | opaque height within ±15 % of the entity's other slots | cut the slots from one clip, or regenerate with the same first frame. |
| note: border | opaque px on the frame edge | the subject or a remnant reaches the clip edge; fine for projectiles leaving the frame. |

Then look at the frames yourself (a contact sheet of 6 frames over a checkerboard) before reporting: gates catch drift and remnants, not a changed face or a wrong action.

## 5b. Redrawing frames through an image model (outline pass, restyle): never cut its sheet by a grid
Image models (GPT Image, Grok...) do not keep the grid of a sheet you send: they change the canvas size, pack figures closer and shift each one a few px. Cutting the returned sheet with fixed cells gave frames that slid, lost half a body and carried slivers of the neighbour.
- Cut back with blob segmentation + per-frame registration to the source frames. Method: key the background by the histogram valley, split into exactly n blobs, fit one sheet scale then ±3–6 % per figure, place by silhouette IoU, then fix the feet line to the source. Keep the model's sheets beside the frames (`<version>/sheets/`) so a recut never needs a regen.
- Write `"source": "vNN"` in the derived version's meta, then gate it against the source (per-frame shift vs clip median, body lost, foreign blobs at the frame edge, feet line vs source; idle ±2 px, actions ±4 px). A gate that only reuses the placement metric passes by construction: always add one independent measure (feet line).
- The bake runs the gate first and must refuse a failing slot; never pick a version just because it is newer or "outlined".

## 6. Hand over
- `assetcrew entity ls --project <id> | grep <entity>`: the new version is `pending`. The person picks and approves in the studio; never approve it yourself.
- Report: version path, model, cost, gate results, what you saw.
- Export approved animations to an engine with the `sprite-sheet` skill.

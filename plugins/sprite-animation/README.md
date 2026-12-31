# Sprite animation

## Requirements

- Python 3.9+ with `numpy` and `pillow`: `python3 -m pip install numpy pillow`. `scipy` is used when present (faster speck removal).
- `ffmpeg` on PATH (`brew install ffmpeg`, `apt install ffmpeg`).
- Node 22+ for `animate.mjs`. No packages.
- For generated clips: `RUNWARE_API_KEY` (https://runware.ai), in the environment, or saved in the studio (Settings > Plugins, read from `plugin-settings.json` in the studio data
  folder: `ASSETCREW_DATA`, default `.data/`). Bring-your-own clips need no key.

## What it does

Turn one character or prop image into a transparent, game-ready frame animation:

1. **Clip**: an image-to-video model animates the image on a flat magenta, green or blue background, camera locked, ending on the start pose (`scripts/animate.mjs`, Runware). Or bring an mp4 from any video tool.
2. **Frames**: chroma key, edge unmixing and spill removal, loose speck removal, one shared crop box, ≤384 px, webp (`scripts/video2frames.py cut`).
3. **Slots**: one clip can give several slots (idle loop + an action). Loops are cut at the best-matching first/last frame pair.
4. **Gates**: feet drift, loop seam, key halo / specks, scale against the entity's other slots, printed. What is worth a look, with the frames (also which frame edge something touches), goes into `meta.json` `checks`, and the studio shows it beside Approve. `check <version> --write` does that for an existing version.

Output lands at the studio layout path as a new version: `entities/<id>/anim/<slot>/v<NN>/0001.webp…` + `meta.json {fps, anchor, model, cost, note, prompt, loop, checks}` (`docs/sync.md`). The agent skill is `skills/sprite-animation/SKILL.md`.

## Examples
```sh
# what the models cost and accept
node scripts/animate.mjs --list

# a prop idle: cut-out, clip, frames in one go (≈ $0.25 with wan3)
node scripts/animate.mjs --image concept.png --remove-bg \
  --subject "A carved wooden totem pole tower with owl and fox faces, a cross-beam hung with small bronze wind bells and dark ribbons, on a base of mossy stones," \
  --idle "the small bronze bells swing gently in a light breeze and the ribbons flutter softly; the wooden pole and its base stay perfectly still" \
  --model wan3 --duration 5 --out work/totem-idle \
  --cut "idle:loop" --entity-dir my-game/asset-studio/entities/bell-totem

# a character: idle, one action, back to the start (≈ $0.17 with the default grok-lite), then two slots from the one clip
node scripts/animate.mjs --image hero.png --subject "A fox archer in a leaf cloak" \
  --idle "he breathes calmly and his tail sways" --action "he draws an arrow and shoots it out of the frame to the right" \
  --x 0.4 --duration 8 --out work/fox
python3 scripts/video2frames.py scan work/fox/clip.mp4
python3 scripts/video2frames.py cut work/fox/clip.mp4 --slot idle=0-3.1:loop --slot attack=3.1-8 \
  --entity-dir my-game/asset-studio/entities/fennick --meta work/fox/clip.json

# the connection dropped or the download failed: get the clip that is already paid (never sends the job again)
node scripts/animate.mjs --resume work/fox

# bring your own clip (flat magenta, green or blue background), then re-check any version
python3 scripts/video2frames.py cut mine.mp4 --slot walk:loop --fps 12 --model "my video tool" --cost 0 --entity-dir …/entities/thornhound
python3 scripts/video2frames.py check …/entities/thornhound/anim/walk/v03 --loop
```

## Models and prices
Measured on Runware in December 2026 with the same first frame and prompt (a bell totem idle, one run per model), cost read back with `includeCost`. Wan 3.0 (70% off) and H3 Lite (50% off) were discounted then; the others were at list price. One prop and one prompt is a small sample: judge new clips by the gates and by eye.

| `--model` | Runware AIR | measured | notes |
|---|---|---|---|
| `seedance-flash` | `bytedance:seedance@2.5-flash` | $0.339 / 5 s at 480p | clean key, base still, natural cloth motion, crisp. First + last frame. |
| `wan3` | `alibaba:wan@3.0` | $0.253 / 5 s, $0.404 / 8 s at 480p (discounted) | as clean as Seedance, seamless 2.4 s loop; the best value while the discount lasts. First + last frame. |
| `omni-flash` | `google:gemini@omni-flash-1.2` | $0.152 / 6 s at 360p | crisp but stiff motion, weak loop point; 9:16 / 16:9 only. |
| `grok-lite` (default) | `xai:grok-imagine@video-1.5-lite` | $0.13 / 6 s at 480p | fast (25 s), no clean loop point. |
| `h3-lite` | `minimax:h3@lite` | $0.075 / 6 s at 480p (discounted) | cheapest; in this test it added glows and halos the key cannot remove and the base drifted. |

Background cut-out (`--remove-bg`): $0.0006 per image. Prices change: `--dry-run` prints the estimate, and every run writes the real cost to `clip.json`, `meta.json` and the cost log.

Cost log: one line `{at, model, cost, out}` per paid call in `<game>/asset-studio/costs.jsonl` (the game is found from `--entity-dir`, the work folder or the current folder; else `<out>/costs.jsonl`). The studio sums every `costs*.jsonl` under the game folder for its weekly spend. `--costs file.jsonl` or `ASSETCREW_COST_LOG` picks another file; outside the game folder the studio does not count it.

`animate.mjs` writes `<out>/job.json` (task id, model, prompt, cost log; no key) before it sends the job. Network errors while it waits are retried, and the cost is logged before the download. `--resume <out>` polls and downloads that job and logs its cost only if the line is not there yet.

Any other Runware video model: `--model <air> --size WxH`.

## How the key works
- First frame (`prep`, `animate.mjs`), `--key auto`: the first of magenta, green, blue that at most 0.5% of the character's pixels come close to (value below ≥ 40), else the one it has least of. The choice and the share per key are printed.
- Clip (`cut`, `scan`), `--key auto`: read from the clip border. Alpha comes from `min(r,b) − g` for magenta, `g − max(r,b)` for green, `b − max(r,g)` for blue, ramp 40→110 (`--ramp`). `#0000ff` is the same as `blue`.
- Any other `#rrggbb` keys by colour distance, with no spill removal and no halo check. Pass it to `cut` too.
- Semi-transparent edge pixels are unmixed from the key colour, then spill is removed in a 2 px band along the edge only, so purple, green or blue paint inside the character is kept.
- Blobs smaller than `--speck` px per megapixel are dropped (0 keeps them, e.g. fireflies).
- Anchor = median foot point (lowest opaque row, centre of the bottom band) as a fraction of the frame, the same `[x, y]` the studio and the sprite-sheet exporter use.

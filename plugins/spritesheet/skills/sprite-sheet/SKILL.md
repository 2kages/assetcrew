---
name: sprite-sheet
description: >-
  Pack animation frames into a texture atlas + engine data (Phaser 3 / PixiJS TexturePacker JSON, Godot 4 SpriteFrames .tres, Unity sprite rects, plain grid) and export every APPROVED animation of an AssetCrew project into a game folder. Use for "export sprite sheet", "make an atlas", "pack frames", "import approved animations into the game", "xuất sprite sheet", "đóng gói atlas", "đưa animation đã duyệt vào game".
---

# Sprite sheets: frames → atlas → game

Two ways in:

- **Studio tool** "Export sprite sheet" (needs the AssetCrew repo; Tools menu on a slot version, or the Tools page): one version → atlas + data file + preview, downloadable. Params: format, max size, padding, trim, scale, power of two, loop, image format.
- **Script** `scripts/export-approved.mjs` in this skill's folder: every approved animation of a project → one atlas per entity in the game's folder. This is the "import approved assets" step of `docs/sync.md`.

Needs Node 22.18+ and the `sharp` package. In the AssetCrew repo `sharp` is found by itself. Installed without the repo: `npm install --prefix <any folder> sharp`, then set `ASSETCREW_SERVER_DIR=<that folder>`. The approved list comes from a running studio (`--url`), the `assetcrew` CLI (`--project`) or a saved manifest (`--manifest`).

## Export approved animations into a game
```sh
node scripts/export-approved.mjs --project <id> --engine phaser|pixi|godot|unity|grid --out <game>/assets/anim [--dry-run]
```
- Source: `--project <id>` (runs `assetcrew approved --json --type anim`), `--manifest file.json|-`, or `--url http://127.0.0.1:8790/api/p/<id>/approved`.
- Only approved picks are exported. An item whose files are `missing` stops the run: report it, do not export a guess.
- One atlas per entity with all its approved slots (`--group slot` for one per slot); an entity too big for `--max-size` (default 4096) is split per slot. An animation too big on its own is left out, named at the end with exit code 1, and everything else is exported: run again with a larger `--max-size` or a smaller `--scale`.
- fps and anchor come from the manifest / `meta.json`; loop from the manifest item's `loop` (the studio fills it from `meta.json`, else the kind's `animSlots[].loop`), else `meta.json` / `project.yaml` when the manifest has none; override with `--loop idle,walk` / `--once attack,death`.
- `<out>/imported.json` records `{"anim:<id>/<slot>": {pick, rev, engine, out, at}}`. Reruns skip items whose pick and approved content (`rev`) are unchanged and whose files are still in `<out>` (`--force` redoes them). `<out>/imported.json` is the exporter's own record; do not edit it. Items that are no longer approved are listed and their files left in place; an atlas they share with approved slots is made again without them. Files of earlier exports that no item uses any more (an atlas split per slot or joined again, another `--image` or `--engine`) are listed at the end of every run until they are gone (`unused` in the record). The script deletes nothing: tell the person which files these are.
- Godot: pass `--res-path res://<folder>/` matching where `--out` sits inside the Godot project. Unity: `--ppu` pixels per unit.
- Atlas image: `--image png` (default) or `webp` (`--quality 90`, 100 = lossless). Trim is on (`--no-trim` keeps full frames); trimmed frames keep their source offsets in every format.

Then run the game's own build / checks and report what was exported (atlas sizes, frame counts, skipped items).

## Engine notes (details and code in the plugin's README, `plugins/spritesheet/README.md` in the AssetCrew repo)
- **Phaser 3**: `load.atlas(key, png, json)`; frames are named `<slot>/0001`; the frame `pivot` sets the sprite origin to the anchor; build anims from `meta.anims` (fps, loop, frames).
- **PixiJS**: `Assets.load(json)` → `sheet.animations.<slot>` for `AnimatedSprite`; frame `anchor` is set; `animationSpeed = fps / 60`.
- **Godot 4**: `.tres` is a `SpriteFrames` resource (speed = fps, loop per animation, trimmed frames via AtlasTexture margin). Set `AnimatedSprite2D.offset = sprite_frames.get_meta("offsets")[anim]` to stand the sprite on its feet.
- **Unity**: `<name>.unity.json` holds sprite rects (bottom-left origin), per-sprite pivots and animations; the README's editor script slices the texture and creates the AnimationClips.
- **Grid**: uniform cells, each animation starts a new row; `<name>.grid.json` gives the cell size, columns and each animation's start cell, count, fps, loop, anchor.

## Library
`lib/pack.ts` (`pack`, `exportSheet`, `gridSheet`, `toTexturePacker`, `toGodot`, `toUnity`) runs in the studio server and in Node 22.18+. Tests (in the repo): `pnpm -C apps/server exec vitest run plugins/spritesheet`.

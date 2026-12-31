# Getting approved assets into your game

Approving copies nothing. An export takes the files you approved and packs or copies them for your engine. The examples use the demo game, Lanternwood, before you change any of its review state.

> [!TIP]
> **Fastest: let your agent do it.** It packs every approved animation for your engine and leaves an import script in your game for the next time; approving and checking the result in the game stay yours.

```text
Export every approved animation of my AssetCrew project into my game.
Game folder: /path/to/my-game
AssetCrew folder: /path/to/assetcrew
Engine: phaser        (or pixi, godot, unity, grid)

1. In the AssetCrew folder, read plugins/spritesheet/README.md and plugins/spritesheet/skills/sprite-sheet/SKILL.md (the `sprite-sheet` skill). Run `assetcrew project which` in the game folder to get the project id. No `assetcrew` command: use `node packages/cli/bin/assetcrew project which --root <game folder>` in the AssetCrew folder.
2. Look at how the game loads its animations, and choose the output folder for the atlases. Use a folder that holds nothing else, or the one from the last export.
3. In the AssetCrew folder, do a dry run:
   node plugins/spritesheet/scripts/export-approved.mjs --project <id> --engine <engine> --out <full path of the output folder> --dry-run
   For Godot add --res-path with the res:// path of the output folder. Show me the list and the output folder, and wait for my OK. If nothing is approved, or it reports missing files, tell me and stop.
4. Write an import script in the game repo, or update the one that is there. It runs the same command without --dry-run and stops with an error when the command does. Take the AssetCrew folder from a setting or an argument, not from a fixed path in the script.
5. Run the script. The exporter keeps its own record, imported.json, in the output folder: which version went where. Do not edit that file. Read its `out` lists for the file names.
6. If an animation is reported as too big, the others are exported and the exit code is 1. Tell me which one it is. Do not choose --max-size or --scale without asking me.
7. Make the game load the atlases with the import code from the README, then run the game's own build or checks.

Only export what is approved. Do not approve anything, do not change the original frames or their meta.json, do not delete files from the game.
Report: what was exported with the atlas sizes, what was skipped and why, what is no longer approved, which files are no longer used, and how I run the script next time.
```

Change the first lines, then paste it into your agent's terminal in the AssetCrew folder or in the game repo, or into the studio [chat](chat.md).
The agent shows you a list first and writes only after your OK. The export is free: it generates nothing.
Then start the game and look at the animations: size, feet on the ground, loops.

## Ask your agent

| Job | What to say |
|---|---|
| Export again after new approvals | "Run our AssetCrew import script. Tell me what was exported, what was skipped, and what is no longer approved. Delete nothing." |
| Sounds, maps and UI parts too | "Extend our import script: copy the approved sounds, maps and UI parts from `assetcrew approved --json` to where the game loads them. Copy nothing that is not in that list. Record each item's `pick` and `rev`, skip what has not changed, and stop if an item has `missing` files. Read "Out: import approved assets into the game" in the rules file that `assetcrew project which` prints." |
| Check before a release | "Compare `assetcrew approved --json` with the imported.json of the last export. List animations that are newer, missing or no longer approved. Change nothing." |
| Smaller files | "Add `--image webp --quality 90` to our import script and run it once with `--force`. Make the game load the .webp files, and check that it still builds. Tell me the sizes before and after, and which .png files are no longer used. Delete nothing." |
| One quick test | "Run `assetcrew tool run spritesheet/export-sprite-sheet` on the idle of bramble, v01, for Godot, and tell me where the files are." |

`assetcrew` not found? Install it once: [agent-workflow.md](agent-workflow.md#install-the-command).

## Contents

- [Ask your agent](#ask-your-agent)
- [What the export writes](#what-the-export-writes): files, limits, [too big for an atlas](#when-an-animation-does-not-fit)
- [Load them in your engine](#load-them-in-your-engine)
- [What is not exported](#what-is-not-exported)
- [Why something is missing](#why-something-is-missing)
- [Do it yourself](#do-it-yourself): [list](#list-what-is-approved), [animations](#export-animations-as-sprite-sheets-by-hand), [other files](#import-concepts-sounds-maps-and-ui-parts-by-hand)
- [Tools for one asset](#tools-for-one-asset)

## What the export writes

The studio does not write into your game folder. The exporter that comes with AssetCrew does, and only into the folder named with `--out`. It packs the approved animations of each character into one atlas (one large image with all frames) and writes the data file your engine reads.

| `--engine` | Files per character |
|---|---|
| `phaser` or `pixi` | `bramble.png` + `bramble.json` |
| `godot` | `bramble.png` + `bramble.tres` |
| `unity` | `bramble.png` + `bramble.unity.json` |
| `grid` | `bramble.png` + `bramble.grid.json` |

It also writes `imported.json` in the same folder: the version, the files and the time for each animation. This is the exporter's own record. Leave it there, and let your own scripts keep theirs in another file.

- The next run skips characters whose approved versions are the same and whose files are still there. The record does not include your options, so add `--force` after you change `--scale`, `--image` or another one.
- Nothing is deleted. When you take an approval back, the next run names the animation and leaves its files. If it shared an atlas with others, that atlas is made again without it.
- File names change when an atlas is split or joined again, and with another `--image` or `--engine`. Every run then ends with the files that nothing uses any more (`no longer used, left in place`), until you delete them. It lists only files it wrote itself. `--dry-run` also names the ones the next export would leave behind if every animation fits, as it does not pack anything.
- If an approved animation has lost its files, the exporter stops and exports nothing.

### When an animation does not fit

An atlas is at most 4096 px on a side. `--max-size` changes that.

1. A character that does not fit gets one atlas per animation, for example `bramble_idle.png` instead of `bramble.png`. This holds for every engine, also for `grid`. The file names change, so the game has to load the new ones. The files with the old names stay until you delete them. The exporter lists them at the end of each run.
2. A single animation that does not fit on its own is skipped. Everything else is exported and recorded. The exporter names what it left out and ends with exit code 1, so a script notices.

With `--max-size 2048` the demo ends like this (shortened):

```
5 exported, 0 unchanged.

not exported, too big for a 2048 px atlas on their own:
  bramble/attack v02: 36 frames (~1937 px square) do not fit in 2048×2048: …
Run it again with a larger --max-size (most phones and browsers take 4096, many 8192) or a smaller --scale. Everything else was exported.
```

| Choice | Good for | Know that |
|---|---|---|
| a larger `--max-size` | keeping the full size | every device you ship to must support a texture that large |
| a smaller `--scale`, such as `0.5` | small screens, less memory | add `--force`, or characters that are already exported keep the old size |

The demo fits with `--max-size 2048 --scale 0.5`. A dry run packs nothing, so it does not tell you what is too big.

## Load them in your engine

Your agent finds the import code in the [plugin's README](../../plugins/spritesheet/README.md#import-in-the-engine). In each format the anchor is the point between the feet, so placing a sprite means placing its feet.

| Engine | Good to know |
|---|---|
| [Phaser 3](../../plugins/spritesheet/README.md#phaser-3) | Frames are named `idle/0001`. The speed and loop of each animation are in the data file under `meta.anims`. |
| [PixiJS (v8)](../../plugins/spritesheet/README.md#pixijs-v8) | `animationSpeed` is the frame rate divided by 60. |
| [Godot 4](../../plugins/spritesheet/README.md#godot-4) | Export with `--res-path res://art/anim/`, the folder the files will be in, or Godot does not find the image. The `.tres` is a `SpriteFrames` resource: give it to an `AnimatedSprite2D` as its `sprite_frames`. Set the sprite's `offset` from its `offsets` data, or the feet are not on the node. |
| [Unity](../../plugins/spritesheet/README.md#unity) | `--ppu` sets the pixels per unit (default 100). The README has an editor script for `Assets/Editor/AssetCrewSheetImporter.cs`. Your agent can add it. Then, in Unity, select `bramble.unity.json` and run **Assets → Import AssetCrew sprite sheet**. It slices the image, sets the pivots and writes one `.anim` clip per animation. |

### Another engine: plain grid

With `--engine grid`, every frame has a cell of the same size and each animation starts on a new row. `bramble.grid.json` holds `cellWidth`, `cellHeight`, `columns` and `padding`, and for each animation `row`, `start` (its first cell, counted from 0), `count`, `fps`, `loop` and `anchor`. A cell is as large as the biggest frame, frames sit in its top left corner, and there are `padding` pixels around every cell. The anchor is a fraction of the animation's own `frameSize`, not of the cell.

## What is not exported

- 3D models. They have no approval in the studio, so they are never in the list. Tell your agent which ones to copy from `asset-studio/entities/<id>/model/`.
- The design system. You can approve its sections, but they are not in the list.
- Video and 3D animation versions. `assetcrew approved` lists them once approved. The sprite sheet exporter skips them and says so. Your import script can copy them as files.

## Why something is missing

Ask your agent first: "Why is the attack of hollow-stag not in the game? Check `assetcrew approved`, `assetcrew entity ls` and `assetcrew redo --answered`. Change nothing, tell me what I have to do."

| What you see | Reason | What to do |
|---|---|---|
| counted under `not approved` | it is pending, only chosen, or you sent back the version you had approved; **Choose** does not approve | open it and approve; `assetcrew entity ls --state pending` finds characters |
| the old version is exported, not the new one | you approved the older one. It keeps shipping while the newer one waits, and after you send that back. `assetcrew entity ls --state pending` names both | open the new version and approve it |
| `not exported, too big for a … px atlas on their own` | one animation needs more room than an atlas may have | [run it again with other limits](#when-an-animation-does-not-fit) |
| `waiting for review again` | its files changed after you approved them | look again and approve again |
| a UI item with several candidates | no candidate is chosen | choose one, then approve |
| `MISSING` in the list | the approved files are gone from the folder | restore them, or approve another version |
| not counted anywhere | it is archived, or the file is not where the studio looks | restore it, or see [import.md](../import.md) |

See [reviewing.md](reviewing.md#what-an-approval-covers) for what an approval covers.

## Do it yourself

These are the commands your agent runs.

### List what is approved

This is the only list a game should import from.

```sh
assetcrew approved --project lanternwood
```

If `assetcrew` is not found, install it first: [agent-workflow.md](agent-workflow.md#install-the-command). Inside your game's folder you can leave out `--project`. The studio does not have to be running. You see one line per item, and a count at the end. Some of the lines for the demo:

```
concept  bramble             r2/A          asset-studio/entities/bramble/concept/r2/A.webp
anim     bramble/idle        v01           asset-studio/entities/bramble/anim/idle/v01/ (29 files)
audio    arrow-shot          v02:A         asset-studio/audio/sound/arrow-shot/v02/A.ogg
ui       icon/ember          all variants  asset-studio/ui/icon/ember.png
map      mossbridge-hollow   current       asset-studio/maps/mossbridge-hollow.webp
22 approved in …/examples/lanternwood · not approved: concept 3, anim 6, audio 6, ui 5, map 1
```

A version you approved stays in the list when a newer one comes or you send that back, until you approve or choose another: [what an approval covers](reviewing.md#what-an-approval-covers).

Add `--type concept`, `anim`, `audio`, `ui` or `map` for one type only. Add `--json` for a manifest a script can read. While the studio runs, the same data is at `http://127.0.0.1:8790/api/p/lanternwood/approved`.

Each item has its `type` and `id`, the approved version (`pick`), full paths in `files`, and a `rev` that changes when you approve the same version again with other files. Animations also carry `slot`, `fps`, `anchor` (where the feet are) and `loop`. All fields are described in [sync.md](../sync.md#out-import-approved-assets-into-the-game).

### Export animations as sprite sheets by hand

The exporter is free and needs Node 22.18 or newer. Run it in the AssetCrew folder, first without writing anything:

```sh
node plugins/spritesheet/scripts/export-approved.mjs --project lanternwood \
  --engine phaser --out /path/to/my-game/public/anim --dry-run
```

It lists what it would pack. In the demo that is 8 animations in 6 atlases. Remove `--dry-run` to write the files.

Useful options: `--image webp --quality 90` for smaller files, `--scale 0.5` for half size, and `--loop walk` or `--once attack` to set whether a slot loops. `--help` lists them all.

### Import concepts, sounds, maps and UI parts by hand

These are single files, so a small script is enough. Your agent can write one that fits your game. This one works as it is, or as a starting point: save it in your game as `tools/import-approved.mjs`. It needs Node and no packages.

<details>
<summary>tools/import-approved.mjs</summary>

```js
// Copies approved concepts, sounds, maps and UI parts into the game.
import fs from "node:fs";
import path from "node:path";

const [manifestFile, out] = process.argv.slice(2);
if (!manifestFile || !out) throw new Error("usage: node import-approved.mjs <approved.json> <output folder>");
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
const items = manifest.items.filter((it) => it.type !== "anim"); // animations: the sprite sheet exporter packs them
const lost = items.filter((it) => it.missing?.length).map((it) => it.id);
if (lost.length) throw new Error(`approved files are missing, nothing copied: ${lost.join(", ")}`);

const recordFile = path.join(out, "imported-files.json");
const old = fs.existsSync(recordFile) ? JSON.parse(fs.readFileSync(recordFile, "utf8")) : {};
const record = {};
let copied = 0;
for (const it of items) {
  const key = `${it.type}/${it.id}`;
  const same = it.rev && old[key]?.pick === it.pick && old[key].rev === it.rev
    && old[key].files.every((f) => fs.existsSync(path.join(out, f)));
  if (!same) copied++;
  record[key] = same ? old[key] : { pick: it.pick, rev: it.rev, files: it.files.map((from) => {
    // one file: ui/icon/ember.png; several files (button states): a folder with their own names
    const to = it.files.length === 1 ? key + path.extname(from) : `${key}/${path.basename(from)}`;
    fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true });
    fs.copyFileSync(from, path.join(out, to));
    return to;
  }) };
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(recordFile, JSON.stringify(record, null, 1) + "\n");
console.log(`${copied} copied, ${items.length - copied} unchanged`);
const used = new Set(Object.values(record).flatMap((r) => r.files));
for (const f of Object.values(old).flatMap((r) => r.files)) if (!used.has(f)) console.log(`not used any more, remove by hand: ${f}`);
for (const c of manifest.changed ?? []) console.log(`changed since you approved it, not copied: ${c.type} ${c.id}`);
```

</details>

Run it from your game folder:

```sh
assetcrew approved --project lanternwood --json > approved.json
node tools/import-approved.mjs approved.json assets/imported
```

With the demo's first state it prints `14 copied, 0 unchanged`. Run it again and it prints `0 copied, 14 unchanged`. You get `assets/imported/concept/bramble.webp`, `assets/imported/audio/arrow-shot.ogg`, `assets/imported/ui/icon/ember.png` and so on, plus `imported-files.json`, this script's own record. It is not the `imported.json` of the sprite sheet exporter, so both can use the same folder.

- The file name does not contain the version or take, so your game code stays the same. Approve another take of `arrow-shot`, run both commands again, and `audio/arrow-shot.ogg` is replaced. Only a different file type (`.wav` instead of `.ogg`) changes the name.
- The script does not delete. When a file is no longer used, for example because you took the approval back, the next run names it once and leaves it for you to remove.
- Do not commit `approved.json`: it holds full paths from your computer.
- Change the script to suit your game, for example to skip concepts, which most games do not ship.

## Tools for one asset

Tools work on any version, approved or not. Use them for a quick test, not for shipping a whole game. An agent can run them from its terminal; the commands are at the end of this section.

By hand:

1. Open **Tools** and choose a tool on the left, for example **Export sprite sheet**.
2. Choose an entity, then one of its concept options or animation versions.
3. Under **Settings and run**, choose your engine in **Format**, then press **Run Export sprite sheet**.
4. You see a preview, the atlas and the data file. Download the atlas and the data file with ↓. For Godot, the data file expects the image in the root of your project; the **Import note** says what to change.

<img src="../screenshots/guide-tools.webp" width="100%" alt="The Tools page with the sprite sheet tool and its result">

The **Tools** button on an animation version opens the same tools for that version.

| Tool | What it does |
|---|---|
| **Convert to WebP** | smaller files |
| **Shrink PNG (pngquant)** | smaller PNG files; needs `pngquant` on your computer |
| **Resize** | scales by a percentage, smooth or for pixel art |
| **Trim empty edges** | crops empty borders, the same crop for every frame |

Results go into the studio's data folder. Your game folder and the original version do not change.

**Resize** and **Trim empty edges** can also save their result for review: turn on **Save the frames as a new version** (for a picture, **Save the result as a new version**). It ships only after you approve it.

You do not have to trim an animation before exporting it: the sprite sheet export trims by itself. If you do, the saved version gets a new anchor for the cropped frames, so the feet stay in place.

From a terminal, with the studio running:

```sh
assetcrew tool ls
assetcrew tool run spritesheet/export-sprite-sheet --project lanternwood \
  --entity bramble --slot idle --version v01 --param engine=godot
```

The output lists where each file is. For Resize and Trim, `--save` does what the switch in the studio does.

---
name: assetcrew
description: >-
  Keep a game's assets in sync with AssetCrew, the one place to view and review every game's assets. Use whenever an agent generates or regenerates any game asset (concept, animation, 3D model, sound, music, voice, map, UI part) in a game repo or from a studio chat, so it shows up in the studio for review; and when importing approved assets into a game. Triggers: "AssetCrew", "assetcrew", "sync assets", "put it in the studio", "review assets", "approved assets", "import approved assets", "port asset", "đồng bộ asset", "duyệt asset", "asset đã duyệt", "import vào game".
---

# AssetCrew sync

Files live in the **game repo**; review state (picks, approvals, notes) lives in the **studio**. Agents write files at the layout paths; the person approves in the studio; the game imports only approved picks.

Every `docs/…` file named here is in the AssetCrew repo, not in this skill or the game repo: `assetcrew project which` prints the absolute path of `docs/sync.md` (the full rules) as `rules:`; `docs/contract.md` (routes), `docs/import.md` (layout and import) and `docs/organize.md` are next to it. This page is enough to write files in the standard layout without the repo.

## 1. Find the project
```sh
cd <game repo> && assetcrew project which     # id, adapter, layout, rules doc, server URL
```
`assetcrew` missing → it is `packages/cli/bin/assetcrew` in the AssetCrew repo (`pnpm run link-cli` there puts it on PATH). No AssetCrew on this machine → still write the files at the paths in section 2, tell the person they need the studio to review them, and skip sections 4–6.
No project → import the game (`docs/import.md`). New games use the standard `asset-studio/` layout: it imports with no mapping.

What the person sent back, before anything else:
```sh
assetcrew redo                # item, the version sent back, its path, the note (--answered: also what already waits for review)
```
Answer an item by writing a new version next to the one it names (section 2; a UI item: a new candidate). Nothing else: the studio shows it as `pending` with the note, and it leaves the list. Do not set the state, clear the note or approve. A design section has no versions and stays listed: tell the person it is done.

## 2. Every generation lands where the studio reads it
- `native` adapter, standard layout (base `asset-studio/`):
  - concept round: `entities/<id>/concept/r<N>/<KEY>.png` (A, B, C…) + `round.json`
  - animation version: `entities/<id>/anim/<slot>/v<NN>/0001.png…`, or one `.mp4` / `.webm` / `.glb` + `meta.json` (`fps`, `loop`, `anchor` = feet point `[x, y]` as a fraction of the frame width and height, never pixels)
  - 3D model: `entities/<id>/model/<name>.glb`
  - sound / music / voice: `audio/<sound|music|voice>/<id>/v<NN>/<take>.ogg` + `meta.json` in the version folder
  - map: `maps/<id>.png` + sidecar `maps/<id>.meta.json` · UI part: `ui/<group>/<name>.png` · design system: `design/design-system.yaml`
- A mapped layout uses its own patterns (printed by `project which`): a file that matches no pattern is invisible.
- Code adapter (anything other than `native`): keep using the game's own pipeline and skills; the adapter reads what they write.
- From a studio chat (cwd `.data/sandbox/<pid>` in the studio): results still go to the **game repo** at those paths; the sandbox is scratch, plus `design/` for studio-made UI.
- **Never overwrite**: a new round `r<N+1>` / version `v<NN+1>` each time, so the person can compare.
- Write `model`, `cost` (USD, 0 when free), `prompt` or `note`, and `time` (ISO generation time, with zone) into `round.json` / `meta.json` (map: `maps/<id>.meta.json`, UI part: `<file>.meta.json`). The studio's date filters read `time`; without it they use the file mtime, which copies reset. A new entity needs `entity.json` with `kind` and `names{en,…}`.
- Measured or noticed something the person should look at? Add it to the version's `meta.json` `checks` (`[{id, level: "look"|"info", text, frames?, by}]`; a sound: `takes.<take>.checks`). It shows beside Approve and decides nothing. This is the only change allowed in an existing version (docs/sync.md "Checks").
- Output of another generator (docs/sync.md "Bring output from another generator"): one take = one new version, only the frames that play, in order, renumbered from `0001`; no atlas, poster or preview beside them. Pixel anchor → fraction. Durations within 1 ms of each other → `fps` = 1000 × frames / total ms; uneven → repeat frames on a common tick. `cost` only if charged; its "approved" is never an approval.
- Ids: letters, digits, `_ . -`, starting with a letter or digit. Reuse the id the studio shows (@mention blocks carry it, with the state and the person's review note).

## 3. Give every asset its place (docs/organize.md)
- Level 1 / level 2 / item: UI `category` (`screen` · `component` · `icon` · `background` · `font` · `fx`) → `feature` (the screen / feature: `shop`, `common`…) → item id. Entities: kind → `feature`. Audio: kind → `feature`.
- A new try of an existing item is a **candidate** of it, never a new item: `ui/<group>/<name>/<candidate>/<state>.png`, or `{item: <id>, candidate: <label>}` in the catalog. States (normal / pressed / disabled) are **states** of one item: `ui/<group>/<name>/<state>.png`.
- No model / try / state words in item ids (`chest_gpt` is a candidate `gpt` of `chest`). Ids: lower-case kebab, one language.
- Write `category`, `feature`, tags (`source:exploration|shipped`, `style:`…) into `<base>/catalog.yaml`, a `<file>.meta.json` sidecar, `entity.json` or audio `meta.json`, in the same change as the files.
- Audio can't be seen: give every audio item `names`, `description` (when it plays, what it should sound like) and `image` (repo-relative picture of that moment) or `entity` so the reviewer knows what to listen for. Write them in `audio/<kind>/<id>/meta.json`; when the sounds have no folder of their own (`sfx/<id>.ogg`, a plugin's format), in the item's `audio:` entry of the catalog, by the id the studio shows.
- `assetcrew lint` after a batch: no new unclassified items, no look-alikes, no sound without a description, no metadata warnings. The person accepts suggestions and picks candidates in the studio Inbox.

## 4. Check it shows up (do not skip)
```sh
assetcrew entity ls | grep <id>                       # stages: concept=pending …
curl -s <server>/entities/<id>                      # <server> = the URL `project which` printed
curl -s <server>/audio                              # sounds / music / voice; /maps and /ui the same way
```
Missing → the path does not match the layout: fix the path, not the studio. Then tell the person what to review (entity / slot / version).

Plugin tools (convert, resize, trim, pack, generate) run on the studio server: `assetcrew tool ls`, then `assetcrew tool run <plugin>/<tool> --entity <id> [--slot s --version v] --param k=v [--save]` (`--save` = new studio version to review; frames in, all output frames saved). Outputs stay in the studio data folder.

## 5. Review state: the person approves
Agents never approve and never edit `overlay.json` (the server keeps it in memory and rewrites it whole). To mark your own output redo with the reason, add a note, or pick the version the person named, call the server:
```sh
curl -s -X POST <server>/entities/<id>/status -H 'content-type: application/json' -d '{"target":"slot:idle","state":"redo","version":"v03","note":"feet slide"}'
curl -s -X POST <server>/entities/<id>/slots/idle/pick -H 'content-type: application/json' -d '{"version":"v03"}'
```

Picking another version of an approved slot sets it back to `pending`. A newer version beside an approved one makes the item `pending` (`newer`) until the person decides, and is not in `assetcrew redo`. While it waits or is sent back, the approved one stays importable (`stillApproved`). `note` without `state` changes only the note.
An approval covers the exact files the person saw. New state images in an approved UI item, a candidate beside its single set of files, a catalog merge into it, or overwritten frames send it back to `pending` with a reason: write a new version, never into an approved one. Recording an approval the person gave in chat: name the `version` with its `files` and `rev` as the API gave them when the person looked (`docs/contract.md` "What an approval covers"); the server answers 409 when they changed since and does not guess.
A map has one file and no versions: replacing it sends an approved map back to `pending` and answers a sent-back one. Replace it only when the person asked for that change, else use a new id. Review calls: `<server>/maps/<id>/status`, without `target` and `version`.

## 6. Import approved assets into the game
```sh
assetcrew approved --json [--type concept|anim|audio|ui|map]   # or GET <server>/approved
```
- Import only `items` (absolute `files`; anim items carry `fps`, `anchor`, `clip`, `loop`; a UI item with candidates lists only its picked candidate's files). Convert into the game's runtime folders with the game's own script (write it once, e.g. `tools/import_from_studio.py`, and point the game's skill at it).
- Keep a record in the game repo (`asset-studio/imported.json`: key → pick, `rev`, outputs; the sprite sheet exporter has its own `imported.json` in its output folder): skip items whose pick and `rev` are unchanged, re-import the others, report items that left the manifest instead of deleting silently.
- `changed` = approved before, files changed since: not importable until the person approves again; tell them.
- `missing` files, or an item absent from the manifest: stop and report. Never import candidates or guess.
- 3D models have no studio approval yet and are never in the manifest: import them by the game's own rule and say so.

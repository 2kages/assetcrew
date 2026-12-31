# Sync a game with AssetCrew

AssetCrew is the one place to see and review every asset of every game. This doc covers the two flows that keep it true:

- **In**: every asset an agent generates, in a game session or in a studio chat, lands where the studio reads it, so it shows up for review.
- **Out**: the game imports only what the person approved in the studio.

Skill for agents: `skills/assetcrew/SKILL.md` in this repo (short version of this doc; install: README "Use it from your agent's terminal"). Code: `apps/server/src/approved.ts`, `packages/cli/src/index.ts`.

## Who owns what

| Thing | Lives in | Written by |
|---|---|---|
| Asset files (concept options, animation versions, models, sound takes, maps, UI parts) and their metadata (`entity.json`, `round.json`, `meta.json`) | the **game repo**, at the paths of the project's layout | the agent that generated them |
| Review state: picks, approvals, redo, notes, archived items, studio edits | the **studio overlay** `.data/<project>/` (`overlay.json`, `events.jsonl`, `edits/`) | the person in the studio UI, or agents **over HTTP only** |
| Studio design system and UI parts made in the studio | `.data/sandbox/<project>/design/` | agents (`docs/design-system.md`) |
| Runtime assets the game ships (atlases, webp, packs) | the game's own folders | the game's import script, from the approved manifest |

The studio server never writes a game repo. Agents on `native` projects do, and only at layout paths; on projects with a code adapter (from a plugin) only the game's own pipeline writes there.

## Find the project

```sh
assetcrew project which            # run inside the game repo; --root <dir> from elsewhere; --json
```

It prints the project id, adapter and layout. `assetcrew` is `packages/cli/bin/assetcrew` (put it on PATH: `pnpm run link-cli`, or symlink it into any PATH folder); it reads the same data as the server and needs no server for reads.

No project → import the game first (`docs/import.md`). For a new game, use the standard layout: it imports with no mapping and every agent knows the paths.

## What needs work

```sh
assetcrew redo              # what the person sent back: type, item, the version sent back, its path, the note
assetcrew redo --answered   # also what already has a newer version and waits for the person
```

Start here. For each item:
1. Read the note and open the version it names: that is what the person was looking at.
2. Write a new round / version next to it (paths below), never over it. A UI item gets a new candidate (`ui/<group>/<name>/<candidate>/<state>.png`). For a design section, change the studio design file.
3. That is the whole answer. The studio sees the new version, shows the item as `pending` with the note as the request it answers, and the item leaves `assetcrew redo`. Do not set the state, clear the note or approve.
4. Tell the person what to review. Approving closes the note; sending it back again starts a new request about the version they name.

An item that stays in the list after you wrote the file: the file is not at a layout path (`assetcrew entity ls`, `/audio`, `/ui`), or the item is a design section, which has no versions: tell the person it is done.

## In: register a generated asset

### `native` projects (imported games)

Write the files at the paths of the layout. Standard layout (base `asset-studio/`):

| Asset | Path | Metadata (optional, recommended) |
|---|---|---|
| Entity | `entities/<id>/entity.json` | `{kind, names{en,vi}, group?, level?, upgradeOf?, parent?, fields{}}` |
| Concept round | `entities/<id>/concept/r<N>/<KEY>.png` (A, B, C…) | `concept/r<N>/round.json` `{prompt, model, cost, note, time}` |
| Animation version | `entities/<id>/anim/<slot>/v<NN>/0001.png…` or one `.mp4` / `.webm` / `.glb` | `anim/<slot>/v<NN>/meta.json` `{fps, model, note, cost, time, anchor:[x,y], loop?, clip?}`; `anchor` = the feet point as a fraction of the frame width and height, `[0.5, 0.95]`, never pixels |
| 3D model | `entities/<id>/model/<name>.glb` | |
| Sound / music / voice | `audio/<sound\|music\|voice>/<id>/v<NN>/<take>.ogg` | `audio/…/<id>/v<NN>/meta.json` `{model, cost, prompt, note, time, takes{<take>: {model, cost, seconds}}}` |
| Map | `maps/<id>.png` | sidecar `maps/<id>.meta.json` `{model, cost, prompt, note, time}` |
| UI part | `ui/<group>/<name>.png` | sidecar `ui/<group>/<name>.meta.json` `{model, cost, prompt, note, time}` plus organisation fields (docs/organize.md) |

`time` is when the file was generated (ISO, e.g. `2026-12-20T14:05:00+07:00`; no zone = the machine's local time). The studio's **New** chip and generation-date filters (today, yesterday, a range) read it; without it they fall back to the file's modification time, which a copy or checkout resets.

### Checks

What a tool measured or an agent noticed can stand beside the Approve button. Put it in `meta.json` as `checks`; for a sound, in `takes.<take>.checks`:

```json
"checks": [{ "id": "edge-right", "level": "look", "text": { "en": "Touches the right edge in frames 7-17: is something cut off?", "vi": "…" }, "frames": [7, 8, 9], "by": "sprite-animation" }]
```

- `level`: `look` = the person should look at this, `info` = a measurement (folded away). There is no pass or fail and no score: a check never approves, blocks or sends back anything.
- `text`: one sentence, a string or `{en, vi?}`. `frames`: frame numbers from 1; the studio jumps to them. `by`: who checked.
- Adding `checks` is the one change allowed in the `meta.json` of an existing version. Replace only the entries with your own `by`. It does not touch an approval.
- At most 20 per version; entries without `id`, `level` or `text` are ignored.
- The `sprite-animation`, `game-audio` and `concept-match` skills write them. For files made before: `video2frames.py check <version> [--loop] [--key magenta|green|blue] --write` (`--key`: the background the clip was cut from; what is not measured keeps its earlier entry), `game_audio.py check <take> [--one-shot] --write`.

A project with a mapping (`assetcrew project which` prints its patterns after `layout:`, not `standard`) uses its own patterns instead; a file that matches no pattern is invisible to the studio.

Rules:
1. **Never overwrite.** Each generation is a new round `r<N+1>` or a new version `v<NN+1>`. The person compares versions in the studio; an overwritten file loses the one they liked.
2. Ids: letters, digits, `_ . -`, starting with a letter or digit. Reuse the entity id the studio shows (`@mention` blocks carry it, with the state and the person's review note).
3. Write `round.json` / `meta.json` (a map: its `maps/<id>.meta.json` sidecar) with at least `model`, `cost` (USD, 0 for free paths) and `prompt` or `note`, so the card's details drawer says how it was made.
4. A sound cannot be seen, so describe every audio item for the person who reviews it: `names` `{en, vi?}`, `description` `{en, vi?}` or a string (when it plays in the game and what it should sound like, in the reviewer's language), and a picture of that moment: `image` (repo-relative path to a concept, screenshot or UI part) or `entity` (the id of the character / enemy it belongs to; its picked concept is shown). The audio page shows them on the row; without them the reviewer only sees an id. Where to write them, in any game:
   - the item's own `audio/<kind>/<id>/meta.json` (next to the version folders), when each sound has a folder of its own named after it, as in the standard layout;
   - else the item's entry under `audio:` in the catalog (`docs/organize.md`), by the id the studio shows. It works for every layout and every storage adapter (`sfx/<id>.ogg`, a plugin's format, a sound added in the studio). A field set in both places comes from the item's `meta.json`.

   `assetcrew lint` lists the sounds that have a take and no `description`.
5. A new entity needs `entity.json` with `kind` (otherwise it gets the project's default kind).
6. Check it arrived (the studio caches the scan for 3 s; an open page updates by itself):
   ```sh
   assetcrew entity ls --kind hero | grep <id>                  # stages: concept=pending …
   curl -s 127.0.0.1:8790/api/p/<pid>/entities/<id> | jq '.concept.rounds[-1].id, [.slots[] | {id, v: [.versions[].id]}]'
   curl -s 127.0.0.1:8790/api/p/<pid>/audio | jq '.[] | select(.id=="<id>") | [.takes[].path]'   # sounds; /maps and /ui the same way
   ```
   For a mapped layout, when you add a new kind of folder also run `curl -s 127.0.0.1:8790/api/import/<pid>/check | jq '.rules, .unmatched.topDirs'`: coverage must not drop.
7. `assetcrew lint` also warns about metadata values that cannot be meant: an `anchor` above 2 (pixels), an `fps` that is not a number above 0, a negative `cost`, a wrong type, a file that is not JSON. Lint only reports: it corrects nothing. `fps`, `anchor` and `loop` are part of what the person approves, so correct them in a new version, not in the old file.

### Bring output from another generator

Any tool can make the files. Read its output folder, convert, and write new files at the layout paths; leave the tool's own folder as it is, outside `asset-studio/`.

| What | Rule |
|---|---|
| Version | One take = one new version `v<NN+1>` (a concept picture: one option of a new round). Put the tool's own take number in `note`. |
| Frames | Copy only the frames that play, in play order, renumbered from `0001`. A folder of all frames often holds some the tool cut out: follow its list of selected frames. |
| Back and forth | A ping-pong loop that lists only the way forward: add the way back without the two end frames (`1 2 3 4` becomes `1 2 3 4 3 2`). |
| Anchor | A fraction of the frame: pixel x / frame width, pixel y / frame height. |
| Timing | AssetCrew plays one `fps`. Durations that differ by at most 1 ms are one speed: `fps` = 1000 × frames / total ms (41, 42, 42 ms → 24). Clearly uneven ones: repeat each frame on a common tick (100, 50, 50 ms → tick 50 ms, `fps` 20, the first frame twice) and say so in `note`. Count the files before you write them; a very short tick makes thousands, so round the durations to a coarser one. |
| Not in a version folder | Atlases, sheets, posters, previews. Each picture there becomes a frame, and a video there replaces the frames. |
| Cost | `cost` only when money was charged, `0` for a free path. An estimate or a list price goes in `note`, without `cost`. |
| Approval | Another tool's "approved" or "accepted" is never an approval. At most write it as an `info` check. The version waits for the person like any other. |

### Give it a place

Every generated asset gets a level 1 / level 2 place, and a new try of an existing item is a candidate of that item, not a new item (`docs/organize.md`). Write `category`, `feature` and tags into the catalog (`<base>/catalog.yaml`) or a sidecar (`<file>.meta.json`, `entity.json`, audio `meta.json`) in the same change as the files; standard-layout UI parts put states and candidates in folders (`ui/<group>/<name>/<candidate>/<state>.png`). Then:

```sh
assetcrew lint                     # unclassified items, look-alike duplicates (same name but a model / try / state word), id problems, sounds without a description
```

Merges, picks and moves made by the person in the studio live in the overlay; `curl -s $S/org/catalog?from=studio` lists them in catalog shape when they should move into the game repo.

### Generated from a studio chat

Studio chat agents start in `.data/sandbox/<project>` (scratch). The result still goes to the **game repo at the layout paths above**, exactly like a game session. Keep in the sandbox only scratch files and the design folder (`design/`). Image-editor saves go to the overlay by themselves (`POST …/edits`).

### Projects with a code adapter

Some games keep their asset state in their own formats, so the studio reads them through a code adapter that a plugin adds (`docs/plugins.md`; private games keep that plugin outside the studio repo). Keep using the game's own generation pipeline and skills: the adapter reads what they write. Check with `assetcrew entity ls --project <id>`. If a new output folder does not show up, the adapter must learn it.

### Tools from plugins

Conversions and generators that plugins add (`assetcrew tool ls`) run on the studio server against an asset the studio already shows; outputs stay in the studio data folder (`.data/<project>/plugins/…`), the game repo is not written:

```sh
assetcrew tool run image-tools/trim --entity <id> --slot <slot> --version v03 --param padding=2 [--save] [--json]
```

`--save` adds the result as a new studio-made version (like the image editor) for the person to review: every output frame when the tool ran on a slot version's frames, else the first image output. To ship a tool's output in the game, it goes through review and the approved manifest like any other version. Plugin skills (listed on the Agent page, linked by `pnpm run install-skill`) describe their own pipelines.

## Review state: the person decides

Agents do not approve. A generated asset starts as `pending`; the person picks and approves in the studio. When an agent must record state (mark its own output `redo` with the reason and the `version` it is about, add a note, pick the version the person named in chat), call the server, never edit `overlay.json` (the server keeps it in memory and rewrites it whole):

```sh
S=http://127.0.0.1:8790/api/p/<pid>
curl -s -X POST $S/entities/<id>/status -H 'content-type: application/json' -d '{"target":"slot:idle","state":"redo","version":"v03","note":"feet slide"}'
curl -s -X POST $S/entities/<id>/slots/idle/pick -H 'content-type: application/json' -d '{"version":"v03"}'
curl -s -X POST $S/audio/<id>/status -H 'content-type: application/json' -d '{"state":"pending","pick":"v02:b"}'
```

Picking another version of an approved slot or concept sets it back to `pending`. A newer version beside an approved one makes the item `pending` (`newer`) until the person has decided on it, while the approved one stays in the manifest (`stillApproved`); nobody asked for it, so `assetcrew redo` does not list it. Sending back a newer version than the approved one does not take the approval away: the approved one stays in the manifest (`stillApproved`) until another is approved or picked, or it is sent back itself. To change only the note, send `note` without `state`.

An approval covers the exact files the person looked at. Adding a state image to an approved UI item, or a candidate folder to one that had a single set of files, merging another component into it in `catalog.yaml`, or overwriting frames of an approved version takes it out of the manifest and back to `pending` with the reason (`stale`), so always write a new version instead. When you record an approval the person gave in chat, name what was shown: `"state":"approved","version":"v03","files":[…],"rev":"…"`, with `files` and `rev` as the API gives them for that version (concept option, take: `[path]` and `rev`; UI item: the paths of its variants, and their `rev`s sorted and joined with `.`). Read them when the person looks, not when you send: the server answers 409 when the files changed in between, and refuses to guess.

A map has one file and no versions. Replacing the file of an approved map takes it out of the manifest and back to `pending`; replacing the file of a map that was sent back answers the request. Replace it only when the person asked for that change, else draw the new map under a new id. Its review calls go to `$S/maps/<id>/status` (`{"state":"redo","note":"…"}`; an approval needs the `files` and `rev` of `$S/maps`).

Send every body as JSON (`content-type: application/json`), else the server answers 415. All routes: `docs/contract.md`.

## Out: import approved assets into the game

```sh
assetcrew approved                       # table: type, id[/slot], pick, files
assetcrew approved --json [--type anim]  # manifest for scripts
curl -s 127.0.0.1:8790/api/p/<pid>/approved   # same manifest over HTTP
```

Manifest: `{project, adapter, root, at, items[], notApproved{type: count}, changed?[]}`. Each item:

```json
{ "type": "anim", "id": "lyra", "kind": "hero", "slot": "idle", "pick": "v01", "rev": "3f9a0c1d2e4b", "media": "frames", "fps": 8, "anchor": [0.5, 0.9], "loop": true,
  "paths": ["asset-studio/entities/lyra/anim/idle/v01/0001.png", "…"], "files": ["/abs/…/0001.png", "…"] }
```

- `type`: `concept` (approved pick, `pick` = `<roundId>/<key>`), `anim` (approved slot, its picked version; `media` frames | image | video | glb, plus `fps`, `anchor`, `clip`, and `loop`: the version's `meta.json` `loop`, else the slot's `loop` in the kind's `animSlots`, absent when neither says), `audio` (`<version>:<take>`), `ui` (all files of an approved component; for an item with candidates only the picked candidate's files, `pick` = its id, and an approved item without a pick is not listed), `map` (the image or tiles of an approved map and its layers, `pick` = `current`).
- `files` are absolute and exist; an approved pick whose files are gone stays in `items` with the lost path under `missing` (its expected place and an empty `files` when the whole version is gone): stop and report it, do not import a guess. An item with no files left at all is not in the manifest (step 3 below reports it).
- `rev` changes when the same pick was approved again with other files. It is absent when the studio has not seen the files yet, and for a UI item that counts as approved only because every member is.
- `changed` lists items that were approved and whose files are not the approved ones any more (`why`, `files`): they are not in `items` until the person approves again.
- Studio-made files (editor saves, `~overlay/…`; design parts, `~design/…`) resolve to the studio data folder, so they import like any other file.
- Only approved picks are listed. Pending, redo and unpicked items appear only as counts in `notApproved`. An item whose newer version waits for the person or was sent back is listed with the version that is still approved.
- 3D models (stage `model`) have no approval in the studio yet, so they are never in the manifest: import them by the game's own rule and say so.

How a game imports (write this once per game as its own script, e.g. `tools/import_from_studio.py`, and its skill points to it):
1. Read the manifest (`assetcrew approved --json`).
2. For each item, convert / copy `files` into the game's runtime folders with the game's own tools (pack frames into an atlas, webp, trim audio…). The studio does not know the runtime layout; the game script does.
3. Keep a record in the game repo, one file per import script (the sprite sheet exporter keeps its own `imported.json` in its output folder; yours is another file, for example `asset-studio/imported.json`: `{"<type>:<id>[/<slot>]": {"pick": "v03", "rev": "…", "out": [...], "at": "…"}}`). Skip items whose `pick` and `rev` are unchanged; re-import when either changes; report items that left the manifest (approval taken back) instead of deleting their runtime files silently.
4. Build / run the game's gates, then report what was imported.

Code-adapter games whose own export reads their own state files (not the studio overlay) do not see approvals made only in the studio: for them the manifest is the list to port by script until the adapter writes back.

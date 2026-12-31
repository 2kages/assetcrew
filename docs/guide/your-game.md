# Bring your own game

This guide shows how to add a game to the studio, whatever its folders look like, and how to set up its kinds, design system and sorting.

> [!TIP]
> **Fastest: let your agent do it.** It finds your assets, adds the game to the studio and names its kinds, without moving or changing a file in the game; checking the result and approving assets stays with you.

```text
Add my game to AssetCrew.
Game folder: /path/to/my-game        <- CHANGE THIS
Name to show: My Game                <- CHANGE THIS

You are in the AssetCrew folder. If not, ask me where it is. Read docs/import.md first.

Rules
- The game folder is READ-ONLY. Never write, move, rename or delete anything in it.
- Do not approve anything, do not generate assets, do not edit any overlay.json.

1. Check that the studio answers: curl -s http://127.0.0.1:8790/api/projects
   If not, run pnpm start in the background and wait until it answers. If another program answers there, ask me for the studio's port and use it below.
2. Scan, with the absolute path of the game folder:
   node packages/cli/bin/assetcrew import scan <game folder>
   curl -s http://127.0.0.1:8790/api/import/scan -H 'content-type: application/json' -d '{"root":"<game folder>"}'
   The first is easy to read (exit code 3 only means "not standard"). Use the JSON of the second for the next steps:
   - "existing" is there: the game is already a project. Tell me its id and stop.
   - "assetFiles" is 0: tell me and stop.
   - Otherwise use "suggestedId" as the project id. It cannot be changed in the studio later.
3. Import, with mode "auto" if "standard" is true and mode "agent" if it is false:
   curl -s http://127.0.0.1:8790/api/import -H 'content-type: application/json' -d '{"root":"<game folder>","id":"<id>","names":{"en":"<name>"},"mode":"<mode>"}'
   - "project id ... already exists": another game has that id. Ask me for a new one.
   - "auto" makes the project active at once. "agent" makes a draft and returns a "brief": you may read it, but skip its last step (the design system).
4. Write the mapping, .data/sandbox/<id>/layout.yaml in the AssetCrew folder (the check in step 5 returns the full path as "mappingFile"). If one is there from an earlier import, start from it:
   - layout: for a draft, path patterns for this game's folders ("Import by agent" in docs/import.md). For a standard game, copy adapterConfig.layout from .data/projects/<id>/project.yaml unchanged.
   - kinds: one entry per kind of entity you found ("byKind" in the check), with id, names (en) and icon. If .data/projects/<id>/project.yaml already lists kinds, copy them whole and only add what is missing. List animSlots only for animations that exist, and set required: true only where every entity of that kind has one.
5. Check: curl -s http://127.0.0.1:8790/api/import/<id>/check
   Repeat 4 and 5 until coverage is 90% or more, or every folder left out has a reason (raw source art, references, store packs, build output). Do not stretch a pattern to files that are not game assets just to raise the number.
6. Apply: curl -s -X POST http://127.0.0.1:8790/api/import/<id>/apply
7. Confirm: node packages/cli/bin/assetcrew entity ls --project <id>
   curl -s http://127.0.0.1:8790/api/p/<id>/overview

Report: the project id and address, the counts (entities per kind, sounds, maps, UI parts), the coverage, each folder that was not matched and why, the kinds and names you set, and anything you were unsure about. If patterns cannot express where this game keeps its picks, say so.
```

- Paste it in your agent's terminal in the AssetCrew folder. Not installed yet? Start with [getting-started.md](getting-started.md).
- The agent may ask to read your game folder and to call `127.0.0.1`. Both are needed; the calls stay on your computer.
- When it reports, do [the check after the import](#check-the-result). Then review as usual.

## Ask your agent

More jobs, in the same terminal, with the studio running. Change `my-game`, the paths and the port to yours.

| Job | What to say |
|---|---|
| Start a new game from loose pictures | "Read 'Standard layout' in docs/import.md. Copy (do not move) the assets from /path/to/pictures into /path/to/my-game/asset-studio in that layout, with an `entity.json` (kind, names) per entity. Leave the originals alone and overwrite nothing. Ask me when you cannot tell what a file is. Then run `node packages/cli/bin/assetcrew import scan /path/to/my-game` and show me the result. Do not import it yet." When it looks right, use the prompt at the top. |
| Add a game that has no assets yet | "Create /path/to/my-game/asset-studio/project.yaml with the kinds hero, enemy and tower, unless the file exists. Then import the game with POST /api/import on http://127.0.0.1:8790, mode `force`, header `content-type: application/json` (docs/import.md)." |
| Name kinds, require animations | "In project my-game, call the kind `hero` Heroes. Every hero needs idle and attack; cheer is optional. Follow 'Change an imported game' in docs/guide/your-game.md." |
| My folders changed | "Files of my-game are missing in the studio. Compare its layout with the game folder, read-only, and fix the mapping. Follow 'Change an imported game' in docs/guide/your-game.md. Report the counts before and after." |
| Write the design system | "Get the brief: `curl -s -X POST http://127.0.0.1:8790/api/p/my-game/design/brief -H 'content-type: application/json' -d '{}'` and follow it. Ask me before any paid generation. Approve nothing." |
| Sort the parts | "Read docs/organize.md. Run `node packages/cli/bin/assetcrew lint --project my-game` and give each unclassified item a category and a feature with `organize` rules. Follow 'Change an imported game' in docs/guide/your-game.md. Do not merge items; list look-alikes for me." |
| Take a game out of the studio | "Run `curl -X DELETE http://127.0.0.1:8790/api/import/my-game`. Delete nothing in the game folder or in `.data/my-game`." |

## Contents

- [Ask your agent](#ask-your-agent)
- [Before you start](#before-you-start)
- [Check the result](#check-the-result)
- [Import a game with another layout](#import-a-game-with-another-layout)
- [Change an imported game](#change-an-imported-game)
- [Name your kinds, slots and stages](#name-your-kinds-slots-and-stages)
- [Add a design system](#add-a-design-system)
- [Keep a big game sorted](#keep-a-big-game-sorted)
- [Remove a project](#remove-a-project)
- [When you need a plugin](#when-you-need-a-plugin)
- [By hand](#by-hand): [make the files](#make-the-files-yourself), [import in the studio](#import-in-the-studio), [write a mapping](#write-a-mapping-yourself)

## Before you start

- Importing only reads your game folder. Nothing in it is moved, renamed or changed. The studio keeps your approvals and notes in its own folder, `.data/<project id>/`.
- The game must sit outside the AssetCrew folder. A path inside it is refused with "root must not contain or be inside the AssetCrew repo".
- Choose the game's own folder. Your home folder and its parents are refused.

Commands in this guide run in the AssetCrew folder. If you ran `pnpm run link-cli`, you can write `assetcrew` in place of `node packages/cli/bin/assetcrew`.

## Check the result

Open the game's **Overview** and compare it with the report. This part needs your eyes, because only you know the game.

- Do the counts fit? If you have 40 enemies and see 12, a folder is not mapped.
- Is each kind right, and is one character one entity, not two?
- Open two or three entities. Are the concepts, animations and versions where you expect them? Without `fps` in its `meta.json` an animation plays at 12 frames per second.
- Read the folders that were left out. Raw source art, reference pictures and store packs can stay out.

Tell the agent what is wrong in plain words, for example "`art/bosses` holds enemies, not props". It changes the mapping, not your files.

Everything that has a file starts as **Pending review**. New files at the mapped paths show up by themselves in the open page. Add the next version as `v02` or `r2` next to the old one, never over it: overwriting an approved file ends its approval. See [Reviewing assets](reviewing.md).

## Import a game with another layout

You do not have to move anything. The agent writes a *mapping*: patterns that say where this game keeps each kind of file. The prompt at the top does this from a terminal. From the studio chat:

1. In the sidebar, click **＋ Import game**, enter the **Game folder** and press **Check**.
2. Press **🤖 Import with agent**. The project is added as a draft, and the chat opens with a finished brief.
3. Choose an agent and send the brief. It tells the agent not to write, move or rename anything in the game. Its last step asks for a design system too; delete that line if you do not want one now.
4. On the **Overview**, under **Import in progress**, press **Check the mapping**. Look at the counts and at the folders that were left out.
5. Press **Apply mapping**, unless the agent already did. The project becomes a normal one.

If you closed the chat, **🤖 Put the brief in the chat** writes the brief again.

Not every file has to match. **Apply mapping** works below 90%; it needs valid patterns and at least one asset. To do it without an agent, see [Write a mapping yourself](#write-a-mapping-yourself).

## Change an imported game

The studio keeps its own copy of a game's settings in `.data/projects/<project id>/project.yaml`. To change the mapping, the kinds or the sorting rules while the studio runs, an agent (or you) does this:

1. Write `.data/sandbox/<project id>/layout.yaml` with up to three parts: `layout`, `kinds` and `organize`. If there is no such file yet, or `project.yaml` was edited directly since, copy `adapterConfig.layout`, `kinds` and `adapterConfig.organize` from `project.yaml`. Always keep a complete `layout`: a key that is left out goes back to the standard pattern.
2. Change what you need.
3. Look at the counts: `curl -s http://127.0.0.1:8790/api/import/<project id>/check`
4. Apply: `curl -s -X POST http://127.0.0.1:8790/api/import/<project id>/apply`

A kind in `layout.yaml` replaces the whole kind with the same id, so write all its fields. Kinds you do not list stay as they are. Approvals and notes are kept as long as the ids stay the same, and no file in the game changes.

## Name your kinds, slots and stages

A *kind* is a type of entity, such as hero or tower. You do not have to declare any: each `kind` in an `entity.json` becomes one, and its slots are the slot folders found. Declare kinds when you want proper names, icons, or a list of animations that every hero must have.

Tell the agent the names and which animations are a must; it writes a block like this and [applies it](#change-an-imported-game):

```yaml
kinds:
  - id: hero
    names: { en: Heroes }
    icon: "🗡️"
    representation: frames
    stages: [concept, animation]
    cardFields: [role]
    animSlots:
      - { id: idle, names: { en: Idle }, loop: true, required: true }
      - { id: attack, names: { en: Attack }, required: true }
      - { id: cheer, names: { en: Cheer } }
```

| Field | Meaning |
|---|---|
| `id` | The value used as `kind` in `entity.json`. |
| `names` | What the sidebar shows. `en` is needed, `vi` is optional. |
| `representation` | `frames`, `image` or `glb` for entities. |
| `stages` | The columns on the **Overview**: `concept`, `model`, `animation`. `animation` is always added. |
| `cardFields` | Up to four keys of `fields` in `entity.json` to show on the card. |
| `animSlots` | The animations this kind should have. |

With this block, a hero that only has an idle shows `attack` as **Missing**. `cheer` is optional, so it is not listed until a version exists. If no slot has `required`, every declared slot counts as missing until it has a version.

- Only `id` is required. Without `names` the studio makes one from the id. Without `representation` it is `frames`, and without `stages` the kind has `concept` and `animation` (and `model` when `representation` is `glb`). `cardFields` and `animSlots` are empty when left out.
- The same block can sit in the game, in `asset-studio/project.yaml`, next to `names` for the game's name. The studio reads that file only at import.
- If you edit `.data/projects/<project id>/project.yaml` directly, restart the studio. If the project is then gone from the list, the file has a mistake. A line in the terminal that starts with `skip project` holds the error. If there is no such line, the file is not valid YAML; the studio leaves it out without a message.

Maps, UI, sounds and music have their own pages and need no declaration.

## Add a design system

The design system holds the style and the rules for your game's UI. Agents read it before they draw a UI part. Find it under **Game UI**, tab **Design system**.

Sections without content show **Missing** and a hint of what belongs there.

With an agent: send the message from [the table](#ask-your-agent), or press **🤖 Build design system with agent** (it reads **Complete with agent** when several sections are filled), or **🤖 Fill with agent** on one section. The chat opens with a brief; you choose the agent and send it. The agent writes into the studio folder `.data/sandbox/<project id>/design/`, not into your game. If the game has no design files yet, the brief asks for three style directions first, and you pick one.

You approve each section yourself, as with any asset.

<img src="../screenshots/guide-design.webp" width="100%" alt="The Design system tab under Game UI in the Lanternwood demo">

### Write it by hand

Create `asset-studio/design/design-system.yaml` in your game:

```yaml
names: { en: My Game UI }
tokens: [asset-studio/ui/tokens.json]
sections:
  - id: style
    summary: Warm, hand-painted, readable at small sizes.
    prompt: "hand-painted game UI, warm amber accent, thick dark outline, no text"
  - id: components
    items:
      - { id: button/primary, title: Primary button, text: "The main action on a screen", states: [normal, pressed] }
      - { id: button/close, title: Close button, text: "Closes a popup", states: [normal] }
```

The page then shows your style prompt, the tokens with color swatches, and both buttons. `button/close` has no picture yet, so it gets a **🤖 Create with agent** button. Paths start at the game folder. A missing token file is reported as a problem at the top of the page, a missing picture as a warning.

If both files have the same field, the studio file wins. All sections and fields are in [Design system](../design-system.md).

## Keep a big game sorted

With hundreds of parts, a flat list is hard to review. Each item can have a category, a feature (the screen or part of the game it belongs to) and tags. **Game UI**, the entity lists and **Audio** can be filtered by them.

An agent can place most items with rules, for example "everything in `icon/` is an icon". The message is in [the table](#ask-your-agent). This changes only the studio's classification. Files and ids stay where they are.

You decide the rest in **Game UI**, tab **UI components**, **Inbox**:

- It suggests places for items that have none, and shows items that look like tries of the same part. Press **Accept** or **Dismiss**. Nothing is applied without you.
- To place items yourself, tick the cards and press **Move…**.
- Merging is different from sorting: if one of the parts was approved, the merged part waits for review again.

<img src="../screenshots/guide-ui.webp" width="100%" alt="UI components of the Lanternwood demo under Game UI">

What you set in the studio wins over the rules. To keep the classification in your game repo instead, have the agent write `asset-studio/catalog.yaml`. The file format, the categories and naming rules are in [Organise assets](../organize.md).

## Remove a project

There is no button for this. Ask your agent with the message in [the table](#ask-your-agent), or run it yourself while the studio is running: `curl -X DELETE http://127.0.0.1:8790/api/import/my-game` with the id of your project. It answers `{"ok":true}`. Reload the page and the project is gone from the list.

- Your game files are not touched.
- Your approvals and notes stay in `.data/my-game/`. Import the same folder again under the same id and they are back.
- The project's settings move to `.data/projects/.removed/`. The next import does not use them. If you had a mapping file, `.data/sandbox/my-game/layout.yaml`, it stays: [apply it](#change-an-imported-game) after the next import and your mapping and kinds are back. Otherwise copy your changes from `.removed/`.
- To forget the reviews as well, delete `.data/my-game/` and `.data/sandbox/my-game/` after removing the project. This cannot be undone. The second folder also holds UI parts that agents made in the studio.

Lanternwood cannot be removed this way: it answers "project lanternwood was not imported from the studio". To hide it, start the studio with `ASSETCREW_EXAMPLES` set to an empty folder. See [Settings and help](settings-and-help.md#environment-variables).

## When you need a plugin

A mapping describes where files are. It is not enough when the game keeps the facts in a format of its own, for example all chosen pictures in one big JSON file. Then a plugin with a *storage adapter* has to read that format, and someone has to write its code. See [Storage adapters](../plugins.md#storage-adapters). Try a mapping first: you can review the files with it, even if the studio does not know what the game had chosen before.

## By hand

You need none of this when an agent does the import.

### Make the files yourself

If you follow the standard layout, no configuration is needed. Everything goes into one folder named `asset-studio` in your game.

This is a small complete example with one hero, one map and one button. Use any pictures you have.

```
my-game/
  asset-studio/
    entities/ember-knight/
      entity.json
      concept/r1/A.png  B.png  round.json
      anim/idle/v01/0001.png  0002.png  0003.png  0004.png  meta.json
    maps/first-level.png
    ui/button/primary/normal.png  pressed.png
    ui/tokens.json
```

What the names mean:

| Part | Meaning |
|---|---|
| `ember-knight` | The id. Use letters, digits, `_`, `.` and `-`, starting with a letter or digit. |
| `r1`, `r2` | Concept rounds. Each picture in a round is one option: `A`, `B`, `C`. |
| `idle` | An animation slot. Any folder name becomes a slot. |
| `v01`, `v02` | Versions of the animation. |
| `0001.png` | Frames, in order. A version can also be one `.mp4`, `.webm` or `.glb`. |
| `button/primary` | A UI part: group, then name. The files in it are its states. |

Pictures can be `.png`, `.webp` or `.jpg`. A `.gif` or `.mov` does not show up.

`entity.json` says what the entity is:

```json
{ "kind": "hero", "names": { "en": "Ember Knight" }, "group": "Starters", "fields": { "role": "Tank" } }
```

`round.json` says how a concept round was made:

```json
{ "prompt": "a small knight carrying a glowing ember, full body, plain background",
  "model": "my image model", "cost": 0.02, "note": "A: round helmet. B: tall and thin.", "time": "2026-12-20T14:05:00" }
```

`meta.json` says how an animation plays and how it was made. `anchor` is the feet point, as a share of width and height:

```json
{ "fps": 8, "anchor": [0.5, 0.95], "loop": true, "model": "hand-drawn", "cost": 0, "note": "first idle" }
```

`ui/tokens.json` lists the colors and sizes of your UI:

```json
[
  { "id": "color.ember", "group": "color", "value": "#F2A541", "use": "The one main action on a screen" },
  { "id": "space.m", "group": "space", "value": "16", "use": "Gap between parts" }
]
```

Only `kind` in `entity.json` is needed. The rest is optional. Without `fps` an animation plays at 12 frames per second. `cost` is in US dollars.

Sounds go to `audio/<sound|music|voice>/<id>/v01/A.ogg`; `.mp3`, `.wav` and `.m4a` work too. The full list of paths is in [Import a game](../import.md#standard-layout). [`examples/lanternwood`](../../examples/lanternwood) is a finished example to copy from.

Check the folder. The scan changes nothing:

```sh
node packages/cli/bin/assetcrew import scan /path/to/my-game
```

For the files above it prints `STANDARD — imports without an agent`, and among the rules:

```
  ✓ found     1 entities, 0 sounds, 1 maps, 1 UI parts
  ✓ coverage  9 / 9 asset files matched (100%, need 90%)
  ✓ ids       ids use letters, digits, _ . -
  ✓ kinds     kinds: hero
```

Folders with files it did not recognise are listed at the end.

Common mistakes:

- A comma too many in a JSON file. The studio skips a file it cannot read, without a message. If `entity.json` is broken, the entity gets the kind `asset` and the `kinds` line shows ✗. The scan does not check the other JSON files; after the import, `assetcrew lint` names the ones that cannot be read and values that cannot be right, such as an anchor in pixels.
- Another name for a round folder. Write `r1`, `r2`, `r3`. A folder named `round2` is counted as round 1.
- Files directly in `asset-studio/` or in a folder that is not in the layout. They count as not recognised.

### Import in the studio

1. In the sidebar, below the project switcher, click **＋ Import game**.
2. Type the path under **Game folder**, or press **📁 Choose…**, open the folder and press **Choose this folder**. Folders that hold an `asset-studio` folder have a badge.
3. Press **Check**. The report shows each rule with ✓ or ✗, and how many files were recognised.
4. If it says "Follows the standard layout: imports without an agent", check the **Project id** and the name (the id cannot be changed in the studio later), then press **Import**. The project opens on its **Overview**.

<img src="../screenshots/guide-import.webp" width="100%" alt="The Import game page after a check that passed">

A game without a single asset does not pass the check. Create the folder `asset-studio` with a `project.yaml` that has your [kinds](#name-your-kinds-slots-and-stages), then import the game and press **Import as is**. The **Overview** then says "No assets here yet" and shows the folder for the files. **＋ Add entity** on the page of a kind lists a character or prop, so there is something to generate for. No file is created in your game.

**Import as is** also works for a game with another layout, but adds only what the standard layout finds. If the check found nothing, that project is empty.

### Write a mapping yourself

Suppose the game looks like this:

```
other-game/
  art/chars/ranger/concept_1_A.png  concept_1_B.png  run/f01.png  run/f02.png
  art/mobs/slime/concept_1_A.png
  levels/forest/bg.png  sfx/jump.wav  ui/buttons/play.png
```

1. Write a file `layout.yaml`, anywhere outside the game:

   ```yaml
   layout:
     base: .
     entity: art/{kind}/{id}
     concept: '{entity}/concept_{round}_{key}.{img}'
     anim: '{entity}/{slot}/{frame}.{media}'
     audio: sfx/{id}.{audio}
     map: levels/{id}/bg.{img}
     ui: ui/{group}/{name}.{img}
     kindMap: { chars: hero, mobs: enemy }
   ```

2. Test it until the counts are right:

   `node packages/cli/bin/assetcrew import scan /path/to/other-game --mapping /path/to/layout.yaml`

3. In the studio, press **🤖 Import with agent** to create the draft. The brief waits in the chat box and nothing is sent. Delete it.
4. Copy your file to `.data/sandbox/<project id>/layout.yaml` in the AssetCrew folder.
5. On the **Overview**, press **Check the mapping**, then **Apply mapping**.

All tokens and rules are in [Import by agent](../import.md#import-by-agent).

The two buttons are only there for a draft. To change the mapping later, see [Change an imported game](#change-an-imported-game).

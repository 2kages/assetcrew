# Use AssetCrew from your agent's terminal

This guide is for work in your agent's own terminal, without the chat panel. You review in the studio, and the agent reads your notes with the `assetcrew` command and writes new versions into the game repo.

> [!TIP]
> **Fastest: let your agent do it.** It works through everything you sent back and puts a new version of each item in the studio; looking at the results and approving stay yours.

```text
Work through everything I sent back in AssetCrew.
1. Run `assetcrew project which`. If the command is missing or finds no project, stop and tell me.
   Then read the `assetcrew` skill. If you do not have it, read the file printed after `rules:`.
2. Run `assetcrew redo`. For each item, open the version it names and read my note.
3. Tell me what you plan to change for each item and what it will cost. Wait for my answer before
   you generate anything.
4. Write each fix as a new version next to the old one; for a UI component, a new candidate. Never
   overwrite an asset file. Record the model, the cost and the prompt as the rules say. A section
   of the design system has no versions. With the studio running, send a POST request to
   <server>/design/brief with the JSON body {"section":"<id>"}; <server> is the address that
   `assetcrew project which` prints. Follow the brief it returns, but show me the new text and wait
   for my answer before you write it.
5. Do not approve, do not change a review state or a note, and do not edit overlay.json.
6. Run `assetcrew redo --answered`. Each finished item should be listed as answered. If one is not,
   compare the paths of your new files with those in the rules. Move only files you made, and only
   if a path is wrong. If the paths are right, change nothing more and tell me. A design section
   always stays in the list.
Report for each item: the new version, what you changed, the cost, and what you could not fix.
```

- Where: your agent's terminal, started in the game repo. The first time, run the [setup](#set-it-up-once) below.
- The agent shows you a plan and a price, then writes the new versions after you answer.
- Then you open the studio, compare each new version with the old one, and press **Approve** or send it back again.

## Ask your agent

Say these in the game repo, after the setup. `wren/attack` and `thornhound/walk` are from the demo: use your own ids.

| Job | What to say |
|---|---|
| See what is waiting | Run `assetcrew redo --answered` and `assetcrew entity ls --state pending`. Tell me what I sent back and what waits for my review. Change nothing. |
| Fix one item | Run `assetcrew redo` and take only `wren/attack`. Tell me your plan and the cost first, then write a new version. Do not approve it. |
| Check animations before I look | Run `assetcrew entity ls --state pending`. In each pending animation, look for cut-off edges, sliding feet and a jump at the loop point. Add what you find as `checks` in that version's `meta.json`, in the format of the rules file that `assetcrew project which` prints. Change nothing else. |
| Compare with the concept | Use skill `concept-match` on `thornhound/walk` v02 and its concept. Tell me which design details were kept, changed or lost, and put the changes beside Approve as checks. |
| Tidy names and categories | Run `assetcrew lint` and explain what it reports. Propose fixes, and wait for my answer before you change a file. |
| Import what is approved | Import the files from `assetcrew approved --json` with our import script. Nothing else. If we have no script, a file is missing or an approval no longer counts, stop and tell me. |

Only fixes that generate images, video or sound cost money. With the bundled skills they need an API key: [generating.md](generating.md). The comparison needs Python with `numpy` and `pillow`. If your game has no import script yet, let your agent write it: [exporting.md](exporting.md).

## Contents

- For your agent: [short messages](#ask-your-agent), [setup](#set-it-up-once)
- Understand: [what happens](#what-happens), [what agents must not do](#what-agents-must-not-do)
- By hand: [install the command](#install-the-command), [install the skill](#install-the-skill), [other commands](#other-commands)

## Set it up once

The agent needs the `assetcrew` command, the skill, and a few lines in the file it always reads in your game repo. Start your agent in the game repo, put in the path of your AssetCrew folder, and paste:

```text
Set up AssetCrew for this game repo. My AssetCrew folder is /path/to/assetcrew (REPLACE THIS).
1. In the AssetCrew folder run `pnpm run link-cli`, then `pnpm run install-skill`. They put the
   `assetcrew` command in ~/.local/bin and link the skills into ~/.claude/skills and
   ~/.agents/skills, for all my projects. If one prints that dependencies are missing, run
   `pnpm install` there, then both again. If one prints a note about PATH or skips something, tell
   me. Do not edit my shell settings without asking. If `assetcrew` is not found afterwards, call
   packages/cli/bin/assetcrew in the AssetCrew folder by its full path.
2. Back in this repo, run `assetcrew project which`. If it finds no project, tell me to import
   the game in the studio first, do step 3 and skip step 4.
3. Find the file you always read in this repo, such as CLAUDE.md or AGENTS.md. If there is none,
   create the one you read. If it has no "Game assets" section, add this one and leave the rest
   of the file as it is:

   ## Game assets
   Assets are reviewed in AssetCrew. Use the `assetcrew` skill for any asset work.
   - Start with `assetcrew redo`.
   - Write every result as a new version. Never overwrite a file.
   - Never approve. I do that in the studio.

4. Run `assetcrew redo` to see that it works. Do not start on the items.
Do not generate, move or delete any asset, and do not commit.
Report what you ran, which file you changed, and what is left for me to do.
```

Then start a new agent session, so that it loads the skill and the new lines. If the game is not in the studio yet, import it first: [your-game.md](your-game.md).

## What happens

The outputs below are from the demo in its first state. Yours differ once you have reviewed something. Long parts are cut and marked with `…`.

### 1. You send something back

In the studio you press **Send back** and write what should change: [reviewing.md](reviewing.md). Sending back does not start an agent. The demo has five such items.

<img src="../screenshots/guide-sendback.webp" width="100%" alt="An animation slot that was sent back, with its note">

### 2. The agent reads what you sent back

```console
$ assetcrew redo
anim    gloamling/death v01  asset-studio/entities/gloamling/anim/death/v01
        Dissolve looks like holes punched in the sprite. Want smoke that rises and thins, eyes last.
anim    wren/attack v01  asset-studio/entities/wren/anim/attack/v01
        The lantern flare is cut off in a straight line at the right edge (frames 7 to 17). Leave more room on the right, or keep the flare inside the frame.
…
ui      icon/moonstone cool-blue  asset-studio/ui/icon/moonstone/cool-blue/normal.png
        Reads as an egg at 48 px. Needs facets and a cooler blue.
…
5 sent back · 1 answered, waiting for review (--answered)
```

Each item has its type, its id, the version you sent back, the path and your note. `--json` gives the same list for scripts.

### 3. The agent writes a new version

The new files go next to the old ones, under the next number:

| You sent back | The agent writes |
|---|---|
| an animation, `wren/attack` v01 | `asset-studio/entities/wren/anim/attack/v02/0001.png` and so on, plus `meta.json` |
| a concept in round 1 | `asset-studio/entities/<id>/concept/r2/A.png`, `B.png`…, plus `round.json` |
| a sound, `gloam-death` v01 | `asset-studio/audio/sound/gloam-death/v02/A.ogg`, plus `meta.json` |
| a UI component, `icon/moonstone` | a new candidate (another try of the same component), `asset-studio/ui/icon/moonstone/<candidate>/normal.png` |

These are the paths of the standard layout. A game imported with a mapping has its own, which `assetcrew project which` prints. All paths and metadata fields are in [sync.md](../sync.md).

`round.json` and `meta.json` should hold at least the model, the cost in USD and the prompt or a note. The studio shows them with the asset, so you can see later how it was made.

### 4. The agent leaves checks for you

When the agent or a tool finds something you should look at, it adds a check to the version's `meta.json`. This entry is from Wren's attack in the demo (shortened):

```json
"checks": [{ "id": "edge-right", "level": "look", "frames": [7, 8, 9], "by": "sprite-animation",
  "text": { "en": "Touches the right edge in frames 7-17: is something cut off?" } }]
```

The text appears beside **Approve**, and **Show frame 7** jumps to that frame. `look` means you should look at it. `info` is a measurement and is folded away. A check never approves, blocks or sends back anything.

### 5. The new version waits for you

As soon as the files are there, the item leaves `assetcrew redo`. The agent changes no state for this. Thornhound's walk is at this point in the demo:

```console
$ assetcrew redo --answered
…
anim    thornhound/walk v01 -> v02  asset-studio/entities/thornhound/anim/walk/v02
        answered, waits for review: Feet slide on the walk loop. Paws must plant and stay put while the body moves.
5 sent back · 1 answered, waiting for review
```

A section of the design system has no versions, so it stays in the list until you approve it. The agent should tell you when it is done. See [design-system.md](../design-system.md).

### 6. The agent checks that it arrived

`assetcrew entity ls` shows the concepts, models and animations that wait for you:

```console
$ assetcrew entity ls --state pending
…
thornhound                   enemy     concept=pending animation=missing  asset-studio/entities/thornhound
    pending  concept r1/C
    pending  slot walk v02 answers v01: Feet slide on the walk loop. Paws must plant and stay put while the body moves.
```

`animation=missing` is correct here: Thornhound has no death animation yet, and the line shows the least finished state.

A new version of something you approved before is listed as `slot walk v02 is new, v01 stays approved`: it waits for you, and v01 keeps shipping until you decide.

`entity ls` covers entities only. For the rest the agent asks the running studio at the `server:` address from `assetcrew project which`, with `/audio`, `/maps` or `/ui` added. Something missing is almost always at a path that does not match the layout: move the file.

### 7. You approve, the game imports

Open the asset, compare the new version with the old one, then press **Approve v02** or send it back again.

<img src="../screenshots/guide-animation.webp" width="100%" alt="An animation slot with its versions and the checks beside Approve">

Only approved picks are in this list:

```console
$ assetcrew approved
concept  bramble             r2/A          asset-studio/entities/bramble/concept/r2/A.webp
anim     bramble/idle        v01           asset-studio/entities/bramble/anim/idle/v01/ (29 files)
…
22 approved in /path/to/assetcrew/examples/lanternwood · not approved: concept 3, anim 6, audio 6, ui 5, map 1
```

The command copies nothing. Your game's own import script reads `assetcrew approved --json`, which has absolute file paths: [exporting.md](exporting.md).

## What agents must not do

The skill tells the agent these rules. They are instructions, not a lock, so keep the game repo under version control.

- Approve anything. Approving is yours.
- Overwrite a round or version. You could no longer compare the two. If the item was approved, it loses its approval and waits for you again. The one change allowed in an existing version is adding `checks`.
- Mark a sent-back item as done. The new version is the answer. The note stays until you approve.
- Edit `overlay.json`. It holds your review state, and the running studio overwrites the whole file.
- Import files that are not in `assetcrew approved`. 3D models have no approval in the studio and are never in that list, so tell the agent which of them to import.

The studio itself does not write into your game repo. Every new file there comes from an agent, a script or you.

## By hand

You need this part only when you do not want an agent to do the setup, or when something in it failed. The lines for `CLAUDE.md` or `AGENTS.md` are in the [setup prompt](#set-it-up-once), under "Game assets".

### Install the command

The skill calls `assetcrew`, which comes from your clone. In the AssetCrew folder:

```sh
pnpm run link-cli
```

This puts `assetcrew` into `~/.local/bin`. If it prints that the folder is not on your PATH, add it to the PATH in your shell's settings and open a new terminal. The command is a link to the clone: when you move the clone, run `link-cli` again.

Test it on the demo, from the AssetCrew folder:

```console
$ cd examples/lanternwood
$ assetcrew project which
lanternwood  adapter=native  root=/path/to/assetcrew/examples/lanternwood
layout: standard (asset-studio/…)
rules: /path/to/assetcrew/docs/sync.md
server: http://127.0.0.1:8790/api/p/lanternwood
```

The command finds the project from the folder you are in. From anywhere else, add `--project lanternwood`. If it says `no studio project has its root at or above …`, you are not in the game repo or the game is not imported: [your-game.md](your-game.md).

The commands on this page read files directly, so the studio does not have to run. Only `tool run` needs it. If you start the studio with your own `PORT` or `ASSETCREW_DATA`, set the same values for the command. Otherwise it looks at another port or another review state.

### Install the skill

A skill is a text file that teaches the agent where files go and what it may not touch. `assetcrew` is the one you need. The others generate, compare or export assets. The setup prompt uses the links to your clone. Choose one way.

#### Links to your clone

Run this in the AssetCrew folder:

```sh
pnpm run install-skill
```

It links `assetcrew` and the skills of every enabled plugin into `~/.claude/skills` and `~/.agents/skills`. A `git pull` in the clone then updates them. It skips `~/.claude` or `~/.agents` when that folder does not exist. If both are missing it links nothing and says so: create the one your agent reads and run it again. A real skill folder with the same name is left as it is.

#### From GitHub, for any agent that reads skills

Run this in your game repo:

```sh
npx skills add 2kages/assetcrew --skill assetcrew
```

Without `--skill assetcrew` it lists all six skills to choose from.

#### From the plugin marketplace of Claude Code

Type these in Claude Code:

```
/plugin marketplace add 2kages/assetcrew
/plugin install assetcrew@assetcrew
```

### Other commands

`assetcrew mention resolve slot thornhound --slot walk --version v02` prints the same text the chat sends for a mention, without the picture: [What the agent receives](chat.md#what-the-agent-receives). Types are `entity`, `concept`, `slot`, `version`, `audio`, `map` and `ui`. Without `--version` you get the chosen version, here v01, not the newest.

`lint` checks that every asset has a category and a feature, that no two are the same item under different names, and that every sound has a description. The agent runs it after a batch of new assets.

```console
$ assetcrew lint
ui: 8 items · 6 classified · 2 unclassified · 1 with merged candidates/states · 2 suggestions waiting
…
  unclassified: icon/wave, panel/portrait
…
Fix: accept the suggestions in the studio Inbox, or write category / feature (sounds: also description) into the catalog (docs/organize.md).
```

The exit code is 3 when something is unclassified, looks like a duplicate, has a bad id or is a sound without a description. That is not a crash. `lint` also warns about metadata with values that cannot be meant, such as an anchor in pixels; a warning does not change the exit code. See [organize.md](../organize.md).

`assetcrew --help` lists the rest. `assetcrew tool ls` lists the tools of your plugins, and `assetcrew tool run` runs one: [exporting.md](exporting.md#tools-for-one-asset).

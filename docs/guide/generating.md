# Making assets with the bundled skills

This guide shows how to get concept art, animations and sound for your game. An agent runs the generators, and you look at the results.

> [!TIP]
> **Fastest: let your agent do it.** You get a new character with concept options, idle, walk, attack and sounds from a one-line idea; choosing the concept, looking, listening and approving stay yours.

```text
Make a new character for my game with the skills concept-art, sprite-animation and game-audio.

Game folder: /path/to/my-game
AssetCrew folder: /path/to/assetcrew
Idea: <one line, for example: a small moss creature carrying a lantern>
Spending limit for the whole job: <amount> USD

Rules
- Read the three skills and the assetcrew skill first. If you do not have them, they are in the AssetCrew folder: skills/assetcrew/SKILL.md and plugins/<skill>/skills/<skill>/SKILL.md. If the command assetcrew is missing, use node <AssetCrew folder>/packages/cli/bin/assetcrew.
- Work in the game folder. From any other folder, such as the one of a studio chat, give the concept and sound scripts --root <game folder>, the animation scripts --entity-dir <game folder>/asset-studio/entities/<id>, and the assetcrew commands --project <id>. If my studio uses another port or data folder than the default, I will tell you: then set PORT and ASSETCREW_DATA for every command.
- Before every paid command, run it with --dry-run. If it prints no price, look the price up first. Retakes count towards the limit. Stop and ask me before a step that would pass it.
- Never overwrite a file. Every result is a new round or version.
- Never approve or choose a version, and never record an approval for me, even if I say that I like something. I do that in the studio.
- Never print an API key or ask me to paste one here. If a key or a program is missing, tell me which one and stop.

Steps
1. Run `assetcrew project which --root <game folder>`. It prints the project id and the server address. If the game is not known or the server does not answer, tell me and stop. Check that the programs the skills need are there, and that all three skills have a key: RUNWARE_API_KEY in the environment, or saved in the studio (GET /api/plugin-host/<skill>/settings on that server; print only `id` and `source`, nothing else).
2. Read the game's style rules, and the kinds its characters use (`assetcrew entity ls`). Tell me the id, name and kind you will use (an id the game does not have yet), a rough price for the whole job, and the dry-run price of the concepts. Wait for my yes.
3. Make one concept round with 3 different options. Look at each one, then tell me what to review. STOP. If I ask for changes, make a new round.
4. When I tell you to go on, run `assetcrew approved --type concept`. If it does not list this character, tell me and wait. Use exactly the file it names.
5. Dry-run the turnaround sheet, one clip for idle and attack, one clip for the walk, and the sounds. The side view for the walk does not exist yet, so use the approved concept for that dry run. Tell me the total. Wait for my yes.
6. Make the first clip and cut both slots from it. For the walk, make the turnaround sheet from the approved concept, crop out the side view (ffmpeg or Pillow can do it) into your work folder, and make the second clip from it. Keep every clip.mp4, so a new cut is free later.
7. Make 4 takes each of a footstep and an attack sound. If you cannot listen to them, say so.
8. Look at the frames. Check for sliding feet, a jump in the loop, colour rims, cut-off parts, details lost from the concept, and a size that differs between the slots. If a new cut can fix a fault, cut again. Ask me before you pay for another clip.

At the end, report the id and version of everything I should review, what looks doubtful, the folder with the clips, and what this job cost (its own lines in the game's asset-studio/costs.jsonl).
```

- Fill in the four lines at the top. Paste it into the studio chat with your game open, or into your agent's terminal in the game repo. It needs [a one-time setup and a key](#before-you-start). Without a key, use [the other prompt](#no-api-key).
- The agent stops three times: for your yes to the first price, for your **Approve** on a concept, and for your yes to the price of the rest. After you approve, write "go on": the agent does not notice it by itself.
- At the end, open the character and play each animation and sound. Approve it, or press **Send back** and write what is wrong.

## Ask your agent

Change the names to yours. In the studio chat, type `@` and pick the asset, so the agent gets its files. In a terminal, write the id and start the agent in the game folder.

| Job | What to say |
|---|---|
| Concept options | Use skill concept-art: make 3 concept options for a new hero called Mossling, a small moss creature carrying a lantern. Dry run first, tell me the price and wait. |
| Change an option | Use skill concept-art: make a new round from Mossling r1/A with a brighter lantern held high, 2 options. Dry run first, tell me the price and wait. |
| Your own pictures, free | Use skill concept-art: file /path/to/a.png and /path/to/b.png as a new concept round for Mossling. Do not generate anything. |
| Turnaround sheet | Use skill concept-art: make a turnaround sheet of Mossling from the approved concept, as a new round. Leave the approved option chosen. Dry run first, tell me the price and wait. |
| Map or UI part | Use skill concept-art: draw a map of a misty marsh with a bridge, under a new id. Do not replace a file. Look up the price, tell me and wait. |
| Idle and attack | Use skill sprite-animation: make an idle and an attack for Mossling from the approved concept, both from one clip. Keep the clip and tell me where it is. Dry run first, tell me the price and wait. |
| Your own video, free | Use skill sprite-animation: cut /path/to/walk.mp4 into a walk loop for Thornhound, as a new version. Do not generate anything. Show me the check results. |
| First frame for your video tool, free | Use skill sprite-animation: prepare /path/to/character.png as a 720x720 first frame on a flat background. Save it in a temp folder and tell me the path. Do not generate anything. |
| Fix a loop jump or a colour rim, free | Use skill sprite-animation: the walk of Mossling has a pink rim. Try a new cut from the clip you kept, as a new version. No new clip. If the old clip is gone, tell me. |
| Frames from another tool, free | Use skill assetcrew: import /path/to/output as new versions of Mossling. Do not generate anything. The full message is [below](#bring-output-from-another-generator). |
| Sound effect | Use skill game-audio: make 4 takes of a soft footstep on wet leaves for Mossling, about 1 second. Dry run first, tell me the price and wait. |
| Music loop | Use skill game-audio: make 2 takes of a gentle forest theme at night with flute, fiddle and harp, no drum kit, no synths. Dry run first, tell me the price and wait. |
| Voice line | Use skill game-audio: make 2 takes of Bramble saying "Hold the line, friends!", deep and warm. Dry run first, tell me the price and wait. |
| Your own recording, free | Use skill game-audio: add /path/to/my.wav as a sound effect with the id leaf-step. Do not generate anything. |
| Lost details, free | Use skill concept-match: compare the newest walk of Mossling with its approved concept and write what changed beside Approve. No score, change nothing else. |
| Work through your notes | Run `assetcrew redo` and read my notes. Tell me the plan and the price for each item and wait. Then write each fix as a new version. |

The skills tell the agent to write new versions, except for maps and UI parts, which have one file per id. They also tell it never to approve. These are instructions, not a lock, so keep your game under version control.

## Contents

- With your agent: [the prompt for a whole character](#making-assets-with-the-bundled-skills), [short messages](#ask-your-agent), [what happens in a whole character](#a-whole-character-start-to-finish), [output from another generator](#bring-output-from-another-generator)
- Set up: [before you start](#before-you-start), [no API key](#no-api-key), [keys](#keys), [cost and budget](#cost-and-budget)
- Your part: [what to look at](#what-to-look-at), [compare with the concept](#compare-with-the-concept), [common faults and what to write](#common-faults-and-what-to-write)
- [Run the scripts yourself](#run-the-scripts-yourself): [concept art](#concept-art), [sprite animation](#sprite-animation), [walk](#a-walk-from-the-turnaround-sheet), [your own mp4](#your-own-mp4-for-free), [sound](#sound-music-and-voice)

## A whole character, start to finish

This is what the prompt at the top does, with Mossling for Lanternwood as the example. At the December 2026 prices below, it costs roughly $0.55 without retakes, with `grok-lite` for the first clip and `wan3` for the walk. Nearly half of that is the walk clip, at a discounted price. You can stop after any step.

| Step | The agent | You |
|---|---|---|
| Concept | makes round 1 with options A, B and C | press **Approve 1A** under the one you want, or ask for another round from the one you like |
| Turnaround | draws the approved design from four sides, as a new round | click **Keep 1A** (the name of your approved option). The sheet is only a reference; **Choose** or **Approve** on it takes your option's place. |
| Idle and attack | makes one 8-second clip and cuts both from it, so the size stays the same | play both |
| Walk | makes a second clip from the side view on the sheet | look at the feet |
| Sound | makes 4 takes each of a footstep and an attack | play every take and approve one |

Everything after the concept follows the picture you approved. Approve it before any clip is paid for, or you may pay for clips of a design you then change.

Heroes in Lanternwood have only Idle and Attack in `project.yaml`, so the walk shows a **custom** badge. You can review and export it like the others. Only what you approved can go into the game: [exporting.md](exporting.md).

## Bring output from another generator

You can make sprites with any tool and still review them here. Your agent copies the finished frames into the game as new versions, for free. Start it in the game folder and change the path and the id:

```text
Use skill assetcrew. Import /path/to/output into AssetCrew as new versions of mossling.
Do not generate anything, and do not change the output folder.
Follow "Bring output from another generator" in docs/sync.md.
First tell me which take becomes which slot and version, with the number of frames and the fps, and wait.
Then write the files, run `assetcrew lint` and tell me what to review.
```

- `docs/sync.md` is in the AssetCrew folder. `assetcrew project which` prints where, so the agent finds it.
- What the other tool calls approved still waits for your **Approve**.
- When you play an animation, look at the speed and at the feet. Those two go wrong most often in a conversion.
- For a video instead of frames, see [your own mp4](#your-own-mp4-for-free).

## Before you start

Do this once:

1. Tell your agent, in the AssetCrew folder: "Run `pnpm run install-skill` and `pnpm run link-cli`, and tell me what they linked or skipped." Or run them yourself. The first links the skills for your agent, the second gives it the `assetcrew` command. See [agent-workflow.md](agent-workflow.md).
2. For the chat, [set up an agent](chat.md).
3. Save [a key](#keys) for the paid skills.
4. Import your game, or practise on Lanternwood: [your-game.md](your-game.md).

If a program is missing, ask your agent: "Check what the skills concept-art, sprite-animation and game-audio need on this computer, and tell me what is missing. Install nothing without my yes."

| Skill | Makes | Needs on your computer | Paid |
|---|---|---|---|
| `concept-art` | concept rounds, turnaround sheets, maps, UI parts | Python 3.9+ | yes, except pictures you bring |
| `sprite-animation` | transparent animation frames | Python 3.9+ with `numpy` and `pillow`, `ffmpeg`, Node 22+ | the clip, not the cutting |
| `game-audio` | sound effects, music loops, voice lines | Python 3.9+, `ffmpeg` and `ffprobe` with libopus | yes, except recordings you bring |
| `concept-match` | a list of differences between an animation and its concept | Python 3.9+ with `numpy` and `pillow` | no |

The two Python packages come with `python3 -m pip install numpy pillow`.

The files go into the game folder, as a new round or version. The concept, animation and sound scripts do not overwrite an earlier one. A new item shows as **Pending review**. A new version of an item you approved before stands beside it: the item reads **Pending review** again, and the approved one still ships until you choose or approve another.

If you practise on Lanternwood, the new files land in your clone. `git status` lists them, and you can delete them when you are done.

## No API key

The skills also take pictures, clips and sounds made somewhere else. Filing, cutting and converting them runs on your computer, needs no key and costs nothing in AssetCrew.

| You want | Without a key | What you still need |
|---|---|---|
| Concept options | your agent paints with its own image tool, or you bring pictures; `concept-art` files them with `--from-file` | an agent that can make images, or any image app, or your own drawing |
| Animation | you bring a video clip; `sprite-animation` cuts it into transparent frames | a video tool that makes a clip from a picture. Nothing in AssetCrew makes a clip without a key. |
| Sound, music, voice | you bring recordings; `game-audio` trims and converts them with `--from-file` | a recording, or any sound tool. Nothing in AssetCrew makes a new sound without a key. |

Not every agent can make images, and a tool you use elsewhere may have its own price or limits. Ask your agent first. Maps and UI parts have no `--from-file`: put the picture at its path in the game folder ([sync.md](../sync.md)).

```text
Make a new character for my game without an API key, with the skills concept-art, sprite-animation and game-audio.

Game folder: /path/to/my-game
AssetCrew folder: /path/to/assetcrew
Idea: <one line, for example: a small moss creature carrying a lantern>

Rules
- Read the three skills and the assetcrew skill first. If you do not have them, they are in the AssetCrew folder: skills/assetcrew/SKILL.md and plugins/<skill>/skills/<skill>/SKILL.md.
- Make no paid call. Run concept-art only with --dry-run or --from-file, game-audio only with --from-file, and never run animate.mjs. The only image generator you may use is one in your own tool list, and only after I say yes to it.
- Never overwrite a file. Every result is a new round or version. Never approve anything: that is my part.

1. Tell me whether you have an image tool of your own, what it may cost me, and which programs the skills need that are missing here. Tell me the id, name and kind you will use. Wait for my yes.
2. Dry-run one concept round with 3 different options. If you have an image tool, paint each printed prompt with it. If not, give me the prompts, and I will make the pictures in another app and tell you the paths. File them as one round with --from-file and tell me what to review. STOP.
3. When I tell you to go on, use the option I approved (assetcrew approved --type concept). Prepare it as a first frame for my video tool with video2frames.py prep, and write me a prompt for an idle clip with a still camera and a flat background. STOP.
4. When I give you the path of my clip, cut it into a loop as a new idle version. Look at the frames and tell me what looks doubtful.
5. When I give you the paths of my recordings, file each one with game-audio --from-file.

If I have no clip or no recording, leave that part out and say so. Do not invent a replacement.
```

## Keys

The three paid skills use [Runware](https://runware.ai) by default. Make an account there and create an API key. Then choose one place for it. Enter it yourself: do not paste a key into a chat with an agent.

In the studio:

1. Open **Settings**, then **Plugins**.
2. Find **Concept art** and type the key into **Runware API key**.
3. Press **Save settings**. The studio says **Settings saved**.
4. Do the same for **Sprite animation** and **Game audio**. Each plugin keeps its own copy of the key.

<img src="../screenshots/guide-plugins.webp" width="100%" alt="The Plugins page in Settings">

Or in the terminal, before you run a script or start your agent:

```sh
export RUNWARE_API_KEY=your-key
```

Use the terminal way if your agent's skills were copied from GitHub instead of linked to this folder: a copied skill may not find a saved key.

When both are set, the scripts use the one from the terminal. A saved key goes into `plugin-settings.json` in the studio's data folder (`.data/`), which git ignores. It is never written to your game.

`concept-art` can also use OpenAI or Gemini (`--provider openai` with `OPENAI_API_KEY`, `--provider gemini` with `GEMINI_API_KEY`). The authors have not run these two live.

## Cost and budget

The plugin authors measured these prices on Runware in December 2026. They change, so do a dry run first. The full tables are in the READMEs of [concept-art](../../plugins/concept-art/README.md#providers-and-prices), [sprite-animation](../../plugins/sprite-animation/README.md#models-and-prices) and [game-audio](../../plugins/game-audio/README.md#models-prices-quality).

| What | Model | Measured price |
|---|---|---|
| Concept image, 1024×1024 | `default` | $0.0024, or $0.0059 with one reference image |
| Concept image, more detail | `best` | $0.069 |
| Animation clip | `grok-lite` (default) | $0.13 for 6 s |
| Animation clip | `wan3` | $0.253 for 5 s, $0.404 for 8 s (discounted at the time) |
| Animation clip | `seedance-flash` | $0.339 for 5 s |
| Background cut-out (`--remove-bg`) | | $0.0006 per image |
| Music | `lyria` (default) | $0.04 per 30 s clip |
| Sound effect | `mirelo` (default) | $0.01 per second, per take |
| Voice line | `gemini-tts` (default) | about $0.002 |

The spending limit in the prompt is an instruction to the agent, not a lock. For a hard limit, use the controls of your account at the provider, if it has them.

Add `--dry-run` to any generating command. It prints the prompt and the model, does not call the paid API and needs no key. It also prints an estimated price for the models in the README tables. For maps, UI parts, OpenAI and Gemini it prints no price, so look that up first. With a reference image the real price is higher than the estimate. The messages above ask your agent for this.

Every paid call adds a line to a cost log, by default `asset-studio/costs.jsonl` in the game folder. When the provider gives no price for an image or a sound, the line says `null` and the sum leaves it out. The **Overview** page adds up the current week, Monday to Sunday, under **Spent this week**. The box appears once something was spent, and the figure can be a few minutes old.

To see your spending against a weekly limit, start the studio with `ASSETCREW_WEEK_BUDGET=20 pnpm start`. It only shows the limit and does not stop a paid call: [settings-and-help.md](settings-and-help.md#show-what-you-spend-per-week).

## What to look at

This part is yours. Checks and an agent's findings are only places to look: an animation with a check can be fine, and one without can be wrong.

- Concept: open the character. The options are side by side under **Concept**. Press **Approve 1A** under the one you want, or write what is wrong and send it back.
- Animation: play the version under **Animation**. What the script measured is beside **Approve**: **Worth a look** for things to check by eye, **Measurements** for the rest. Check that the size does not jump between idle, walk and attack.
- Sound: open **Audio** and play each take. Starting one stops the other. Then press **Approve v01 A**, with the name of the take you played last. In the authors' tests only 1 or 2 in 4 sound effects were good.
- Music: also listen to the end running into the start. The script finds only clicks and jumps in loudness there, not a melody that restarts awkwardly. Ask your agent for a file that plays the loop twice.

[reviewing.md](reviewing.md) explains every control.

<img src="../screenshots/guide-concept.webp" width="100%" alt="Concept options for Gloamling in the demo, with Approve and Send back">

<img src="../screenshots/guide-animation.webp" width="100%" alt="An animation slot in the demo with its versions, and checks beside Approve">

<img src="../screenshots/guide-audio.webp" width="100%" alt="The Audio page of the demo with sound takes">

## Compare with the concept

Let an agent look first. On an animation version, press **With concept**, then **Ask an agent what changed**. This puts both assets and a request for the `concept-match` skill into the chat box. Send it when you are ready. The findings appear beside **Approve** on that version. There is no score, because a painting and a moving frame always differ in pose and light. Agents miss details, so treat the list as places to look.

Then look yourself: **With concept** shows the animation next to its concept, or on top of it. [reviewing.md](reviewing.md) explains the view.

<img src="../media/clip-overlay.webp" width="100%" alt="An animation laid over its concept, then blinking between the two">

## Common faults and what to write

Press **Send back** on the version you are looking at and write a note. Then tell your agent: "Run `assetcrew redo` and work through my notes." The note is all it has to go on: name the frames, say what is wrong, and say what you want instead. The notes for foot sliding and cut off are based on real ones in Lanternwood (Thornhound's walk and Wren's attack).

| Fault | How it looks | Example note | What usually fixes it |
|---|---|---|---|
| Foot sliding | feet glide while the body walks | "Feet slide on the walk loop. Paws must plant and stay put while the body moves." | a new clip that says how each foot lifts and plants |
| Loop seam | a jump each time the loop restarts | "The loop jumps when it restarts. Same pose at the start and end, please." | a cut with `--crossfade 3` (works only when the loop starts at least 3 frames into the clip) or another `--loop-min`, which is free; else a clip with only the loop in it |
| Halo | a pink or green rim, or loose dots | "Pink rim around the hair in frames 4 to 9." | a cut with `--ramp 50 120` for the rim or a higher `--speck` (default 60) for the dots, which is free; a glow baked into the video needs a new clip |
| Cut off | a straight edge where something leaves the picture | "The lantern flare is cut off at the right edge (frames 7 to 17). Leave more room on the right." | a new clip with the character further left (`--x 0.4`) |
| Lost details | something from the concept is missing or has another colour | "The cape is green. In the concept it is orange autumn leaves." | a new clip, or a clearer picture to start from |

A second cut of the same clip costs nothing and writes the next version, as long as the `clip.mp4` was kept. If you suspect the cut, write "try a new cut first, no new clip".

Two checks are easy to misread. The foot point of a walk always moves, so that number is only a measurement: judge the feet by eye. A death animation changes height on purpose. [reviewing.md](reviewing.md) explains the rest.

<img src="../screenshots/guide-sendback.webp" width="100%" alt="A slot in the demo in the redo state, with its note">

Sending back changes no files in your game and starts no agent. What happens next is in [reviewing.md](reviewing.md).

## Run the scripts yourself

You do not need this part when an agent does the work. The commands run from the AssetCrew folder and use the demo game, `examples/lanternwood`. For your own game, replace that path with `/path/to/my-game`. They assume the standard `asset-studio/` layout ([import.md](../import.md)). Mossling does not exist yet: you make it with the first concept command.

The examples keep work files in `.scratch/`, which git ignores. Create it once with `mkdir -p .scratch`.

### Concept art

```sh
python3 plugins/concept-art/scripts/concept_art.py concept mossling \
  --root examples/lanternwood --kind hero --name "Mossling" \
  --prompt "a small moss creature carrying a lantern" \
  --option "round and heavy" --option "thin, long arms" --option "wears a snail shell" \
  --dry-run
```

Read the printed prompts, then run it again without `--dry-run`.

- Keep the prompt short: who it is, the costume or shape, what the eye should go to. The script puts your game's style prompt in front. See [design-system.md](../design-system.md) for where that comes from.
- `--kind` and `--name` are needed only for a new character. Use a kind your project has (in Lanternwood: `hero`, `enemy` or `tower`). With another one the script stops and names the kinds the project has. A project that declares no kinds takes any, and the studio shows it as a new group.
- The script stops on prompts that name an artist or say "in the style of". Describe the look instead.

What lands in the studio: a new round, `asset-studio/entities/mossling/concept/r1/`, with `A.webp`, `B.webp`, `C.webp` and a `round.json` that records the prompt, model and cost.

Pictures you already have become a round in the same way, with no key and no cost. Give one `--from-file` per option, in the order A, B, C:

```sh
python3 plugins/concept-art/scripts/concept_art.py concept mossling --root examples/lanternwood \
  --kind hero --name "Mossling" --from-file round.png --from-file thin.png --model "my paint app"
```

PNG, WebP and JPEG work, and the files are copied unchanged. `--model` is only the name you want recorded. `--prompt` is optional here.

If some options of a paid round fail, the others are still saved. The script names the missing ones and says how to continue, so you do not pay twice.

Change an option you like. Name it as the reference. The result is a new round, and the old one stays:

```sh
python3 plugins/concept-art/scripts/concept_art.py concept mossling --root examples/lanternwood \
  --prompt "Mossling with a brighter lantern held high" --ref r1/A --n 2
```

Turnaround sheet. Add `--turnaround --n 1 --ref r1/A` to draw the character from the front, three-quarter, side and back on one sheet. It also arrives as a new round. Use it as a reference and leave your approved option chosen with **Keep 1A**: if you press **Choose** or **Approve** on the sheet, it takes that option's place.

Maps and UI parts use `map <id>` and `ui <group>/<name>` instead of `concept <id>`. These have one file per id and no rounds. The script refuses to touch an existing file unless you add `--replace`. To keep the old picture, use a new id.

### Sprite animation

The script turns one picture into a short video on a flat magenta, green or blue background, then cuts out the character and saves transparent frames.

First the clip. The picture must exist, also for a dry run. To try the command before you have a Mossling, use the demo's `examples/lanternwood/asset-studio/entities/wren/concept/r2/B.webp`.

```sh
node plugins/sprite-animation/scripts/animate.mjs \
  --image examples/lanternwood/asset-studio/entities/mossling/concept/r1/A.webp --remove-bg \
  --subject "A small moss creature carrying a lantern" \
  --idle "it breathes calmly and the lantern sways" \
  --action "it swings the lantern to the right" \
  --x 0.4 --duration 8 --out .scratch/mossling \
  --entity-dir examples/lanternwood/asset-studio/entities/mossling
```

- Describe the movement, not the looks. The picture already carries the looks.
- `--x 0.4` puts the character left of centre, which leaves room for the swing.
- `--remove-bg` cuts the character out first. Leave it out for a picture that is already transparent.
- `--entity-dir` tells the script which game to log the cost in. Without it, the cost goes to a file in `.scratch/mossling` and the **Overview** does not count it.
- The connection dropped, or the download failed? `node plugins/sprite-animation/scripts/animate.mjs --resume .scratch/mossling` gets the clip you already paid for. It never sends the job again. Starting over costs a new clip.
- The clip is `.scratch/mossling/clip.mp4`. Watch it before you cut. Nothing has reached the studio yet.

Then find where the action starts, and cut:

```sh
python3 plugins/sprite-animation/scripts/video2frames.py scan .scratch/mossling/clip.mp4
python3 plugins/sprite-animation/scripts/video2frames.py cut .scratch/mossling/clip.mp4 \
  --slot idle=0-3:loop --slot attack=3-8 --meta .scratch/mossling/clip.json \
  --entity-dir examples/lanternwood/asset-studio/entities/mossling
```

`scan` prints how much moves at each moment. Adjust the seconds in `--slot` to match. `:loop` looks for the two frames that match best and cuts there. A slot is one animation of the character, such as idle or attack. Slots cut from one clip share one crop, so the character keeps its size between them.

What lands in the studio: a new version per slot, such as `anim/idle/v01/`, with the frames and a `meta.json` (speed, loop, model, cost, prompt, checks, and the anchor, which is the point between the feet).

### A walk from the turnaround sheet

The animation step needs a picture of one character. Open the turnaround sheet in any image editor, crop out the side view and save it as `.scratch/side.png`:

```sh
node plugins/sprite-animation/scripts/animate.mjs --image .scratch/side.png --remove-bg \
  --subject "A small moss creature carrying a lantern, side view" \
  --idle "it walks in place on an invisible treadmill, each foot lifts clearly and plants firmly, and the body stays in the same spot in the frame" \
  --model wan3 --duration 5 --out .scratch/mossling-walk \
  --cut "walk:loop" --entity-dir examples/lanternwood/asset-studio/entities/mossling
```

### Your own mp4, for free

Any video tool works. The cutting runs on your computer and needs no key.

1. Make the first frame. This puts the character on a flat background in a size video tools accept:

   ```sh
   python3 plugins/sprite-animation/scripts/video2frames.py prep my-character.png --size 720x720 --out .scratch/first.png
   ```

   `my-character.png` should be transparent. For a picture on a plain backdrop, add `--bg auto` and look at the result, because shadows may stay.
2. In your video tool, animate `first.png`. Ask for a camera that does not move and a background that stays flat. For a loop, use the same picture as the first and last frame if the tool can.
3. Cut the clip:

   ```sh
   python3 plugins/sprite-animation/scripts/video2frames.py cut mine.mp4 --slot walk:loop --fps 12 \
     --model "my video tool" --cost 0 \
     --entity-dir examples/lanternwood/asset-studio/entities/thornhound
   ```

   The last part of `--entity-dir` is the character's id. Use one that is already in the studio, such as `thornhound` in the demo. For a new character, create `entities/<id>/entity.json` first, for example `{"kind": "hero", "names": {"en": "Mossling"}}`. Without it the character lands in a group of its own, not with your heroes.

The script prints each check with `ok` or `FAIL` and writes the version either way. `FAIL` means "look here", not "rejected".

The background must be one flat colour the character does not use. The scripts take the first of magenta, green and blue that the character does not have. To choose yourself, pass for example `--key blue`.

### Sound, music and voice

```sh
game_audio() { python3 plugins/game-audio/scripts/game_audio.py "$@"; }
game_audio sfx mossling-step --root examples/lanternwood --takes 4 --duration 1 \
  --prompt "Small creature footstep on damp leaves. Foley, close-up, silent background" --dry-run
game_audio music marsh-theme --root examples/lanternwood --takes 2 --bpm 80 --key "F major" \
  --prompt "Gentle storybook forest theme at night: flute, fiddle, harp" --dry-run
game_audio voice bramble-hold --root examples/lanternwood --takes 2 --voice Charon \
  --style "deep, warm, brave" --text 'Hold the line, friends!' --dry-run
```

- The first line defines `game_audio` for the terminal you are in, in bash and zsh. Paste it again in a new terminal.
- A take is one try at the same sound. Always ask for 4 takes of a sound effect. Only 1 or 2 in 4 were good in the authors' tests.
- Say what you do not want in music ("no drum kit, no synths").
- Have a recording already? `game_audio sfx <id> --root <game folder> --from-file my.wav` trims and converts it, with no key and no cost.

What lands in the studio: a new version in `audio/sound/<id>/`, `audio/music/<id>/` or `audio/voice/<id>/`, with takes A, B, C and so on.

To hear how a music loop restarts, write a file that plays it twice, without touching the version:

```sh
game_audio check examples/lanternwood/asset-studio/audio/music/gloam-battle/v02/A.ogg --preview .scratch/twice.ogg
```

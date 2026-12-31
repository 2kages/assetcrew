# AssetCrew

**English** · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

Point at an asset. Tell your agent what to change. Ship only what you approved.

<a href="docs/media/assetcrew.mp4"><img src="docs/media/assetcrew.gif" width="100%" alt="A walk cycle is mentioned in the chat with a complaint; the agent fixes it, the new version is compared and approved. Then two characters are mentioned together and the agent draws one riding the other"></a>

[Try the online demo](https://assetcrew.2kages.com/) (your changes stay in your browser), go to the [quick start](#quick-start), or read the [guides](docs/README.md).

> [!TIP]
> **Fastest: let your agent set it up.** Paste this into Claude Code, Codex, Antigravity or any agent that can run commands. You only look and approve.

```text
Set up AssetCrew for me: https://github.com/2kages/assetcrew
Clone it, read docs/guide/getting-started.md and follow the prompt at its top: install it, link the
`assetcrew` command and the skills, start the studio in the background, and check that it answers.
Then ask me for the folder of my game and bring it in as docs/guide/your-game.md says. Do not move or
rename anything in my game, do not approve anything, and ask before you spend money.
At the end give me the address and tell me what to look at first.
```

Agents make game art faster than anyone can look at it. Judging it still takes a person: do the feet slide, does this boss belong in this game, which of the ten versions is the one? In a long chat those answers scroll away, and a week later nobody knows which file was approved.

AssetCrew is a local web app where you and your agents work on the same assets. Every version is on one page, the chat with Claude Code, Codex, Antigravity or another agent CLI is beside it, and your notes, picks and approvals stay on the asset.

## What it does

**Mention an asset, or several, in the chat.** Press `@` on any concept, animation, sound, map or UI part. The agent gets the file paths, the review state, your note and a picture where there is one. For a concept option or an animation it also gets the exact version you were looking at. Mention two and ask for something that needs both: "draw Fennick riding Thornhound". No paths to paste, no "the second one from yesterday".

<img src="docs/screenshots/chat.webp" width="100%" alt="Two options the agent drew of a fox archer riding a shadow wolf, one of them approved, and a follow-up message that mentions two assets">

**Review what only a person can judge.** Play two versions of an animation side by side on one clock. Lay an animation over its concept, or let the two blink, to see what the design lost. See concept options next to each other, and a redrawn one against the one you sent back. Listen to sound takes one after the other. What the tools measured, such as frames where something is cut off, shows beside the Approve button and never decides for you. Then approve, or send it back with a note. The note stays on the asset until you approve a version. `assetcrew redo` hands it to any agent, and the new version arrives next to the one you rejected.

<img src="docs/media/clip-overlay.webp" width="100%" alt="An idle animation beside its concept, then laid over it, then the two taking turns">

**Start with skills and tools made for game assets.** They come with the repo. [Install the skills](#use-it-from-your-agents-terminal) once, and your agent can use them in the chat and in your terminal:

- [`concept-art`](plugins/concept-art/): characters, enemies, props, maps and UI parts in your game's style, with options A, B and C and turnaround sheets
- [`sprite-animation`](plugins/sprite-animation/): one character image to transparent idle, walk or attack frames, with checks for foot drift, loop seam and key halo
- [`game-audio`](plugins/game-audio/): sound effect takes, music loops and voice lines
- [`concept-match`](plugins/concept-match/): an agent lists which design details an animation kept, changed or lost
- [`spritesheet`](plugins/spritesheet/): atlases and data for Phaser, PixiJS, Godot and Unity
- [`image-tools`](plugins/image-tools/): WebP, PNG compression, resize, trim

`concept-art`, `sprite-animation` and `game-audio` generate through paid APIs with your own key. A concept image costs from under a cent to about $0.07, a short animation clip about $0.08 to $0.40. The others are free and run locally; `concept-match` uses your agent.

**Ship only approved files.** `assetcrew approved` lists them for your import script, and `export-approved` packs only approved animations into sprite sheets. Agents are told never to approve; that click is yours.

The studio runs on your machine and needs no account. The new files in your game repo come from your agent, not from the studio, which keeps your review state in its own folder. Nothing is uploaded unless you use the chat or a generator that calls an online API. Without an agent CLI the chat stays empty and the rest works.

## Four games in the same studio

A tower defense game, a pixel art deckbuilder, a slot-machine roguelite and a 3D action RPG, all in development and all reviewed here.

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="Titan Blood, Overcleave, Land of Twenty Shrines and One Sword Sect opened one after the other, each with two versions compared or a 3D clip playing"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="Bosses of Titan Blood as cards with their review state"><br><b>Titan Blood</b>: 83 characters, towers and effects</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="Pixel art enemies of Overcleave grouped by where they appear"><br><b>Overcleave</b>: enemies grouped by where they appear</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="Units of Land of Twenty Shrines as cards"><br><b>Land of Twenty Shrines</b>: units, read from the folders the game already had</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="A character of One Sword Sect with concept, model and animation stages"><br><b>One Sword Sect</b>: concept, 3D model and clips on one page</td>
</tr>
</table>

More pictures and clips are in the [showcase](docs/showcase.md). The games are made by 2kages: play them or join a wishlist at [2kages.com](https://2kages.com/?utm_source=assetcrew&utm_medium=readme).

## Three results from the demo

The demo game, Lanternwood, was made with AI tools. Each prompt below is the subject part, copied from the `round.json` next to the image. The game's shared style prompt goes in front of it, and each option adds one line of its own.

<table>
<tr>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/fennick/concept/r1/B.webp" width="260" alt="A fox archer in a cloak of autumn leaves with a lantern on the tip of a birch bow">
<br><b>Fennick</b>, round 1, option B
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/hollow-stag/concept/r1/A.webp" width="260" alt="A stag of living shadow with wide antlers hung with unlit lanterns">
<br><b>The Hollow Stag</b>, round 1, option A
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/firefly-hive/concept/r1/A.webp" width="260" alt="A hollow tree stump tower with glowing round windows and fireflies around it">
<br><b>Firefly Hive</b>, round 1, option A
</td>
</tr>
<tr>
<td valign="top"><sub>Fennick, the Fox Archer: an anthropomorphic red fox ranger standing upright, in a hooded cloak made of layered autumn leaves, holding a pale birch longbow; quiver of arrows whose tips glow like fireflies; alert, clever expression, bushy tail.</sub></td>
<td valign="top"><sub>The Hollow Stag: a towering boss creature, a stag made of living shadow with enormous branching antlers hung with dead, unlit lanterns and cobwebs; a hollow ribcage with a faint violet ember inside; long thin legs; ancient and majestic, the lord of the Gloam.</sub></td>
<td valign="top"><sub>Firefly Hive: a defense tower made from a hollow tree stump with round windows, a swarm of glowing fireflies circling it, mushroom shelves on the side, a little wooden lookout platform on top.</sub></td>
</tr>
<tr>
<td valign="top"><sub>Option B: hood down showing large ears, a lantern hanging from the bow tip, a short cape, one arrow nocked.</sub></td>
<td valign="top"><sub>Option A: head lowered, antlers spreading wide like a dead tree canopy.</sub></td>
<td valign="top"><sub>Option A: short and wide stump, many small round windows glowing amber.</sub></td>
</tr>
<tr>
<td><sub>Model: <code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>Model: <code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>Model: <code>gemini-nano-banana-2.1</code></sub></td>
</tr>
</table>

## Quick start

With an agent: paste the [prompt at the top](#assetcrew). By hand:

You need Node.js 22 or newer and pnpm. macOS and Linux are supported. On Windows the automated tests pass, but nobody has used it daily yet; WSL is the safe choice.

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

Open <http://127.0.0.1:8790>. Lanternwood opens with a review in progress: approved heroes, a walk cycle whose new version waits for you, an attack sent back with a note, and sounds still pending. The demo needs no key and no account.

![Reviewing concept options for an enemy in the Lanternwood demo](docs/screenshots/review.webp)

## Ask your agent

Once it is set up, most of the work is a sentence. Say it in the studio chat with the asset mentioned (`@`), or in your agent's terminal.

| You want | Say |
|---|---|
| your notes worked through | Run `assetcrew redo` and make a new version for each item. Tell me the cost first. |
| a new character | Make three concept options for a moss golem that throws lanterns. |
| an animation | Make a walk cycle from the approved concept. Check the feet and the loop. |
| a review prepared | Look through everything that waits for me, add checks, and tell me what to open first. |
| your game brought in | Bring /path/to/my-game into AssetCrew. Do not move any file. |
| approved files in the engine | Export every approved animation as Godot sprite sheets into art/. |

Looking and approving stay yours. Every guide starts with a longer prompt to paste.

## Guides

| Guide | What it covers |
|---|---|
| [Getting started](docs/guide/getting-started.md) | install, the screen, a first review of the demo step by step |
| [Reviewing assets](docs/guide/reviewing.md) | options, versions, compare, overlay, checks, notes, sounds, maps, UI |
| [Chat with an agent](docs/guide/chat.md) | setting up a CLI, `@` mentions with examples, permissions |
| [Work from an agent's terminal](docs/guide/agent-workflow.md) | skills, `assetcrew redo`, the loop from note to new version |
| [Generating assets](docs/guide/generating.md) | concepts, animations and sounds: recipes, keys, prices |
| [Exporting](docs/guide/exporting.md) | approved files into Phaser, PixiJS, Godot, Unity or your own script |
| [Bring your own game](docs/guide/your-game.md) | a new game, or one with its own folders |
| [Settings and help](docs/guide/settings-and-help.md) | configuration, phone access, backup, troubleshooting |

## Chat with your agent in the studio

A chat panel runs the agent CLIs on your computer, on your own accounts. Type `@` to hand an asset to the agent with its paths and review state. Your review note on the asset goes with it.

The studio finds installed CLIs by itself. **Settings → Chat agents** switches them on and off, checks them, changes the command, and adds any other CLI that speaks the [Agent Client Protocol](https://agentclientprotocol.com).

| | Agents |
|---|---|
| Tested with a real chat | Claude Code, Codex, Antigravity, Grok, OpenCode |
| Listed, not tested yet | Gemini, Cursor, Copilot, Qwen, Kimi, Goose, Kiro, Factory Droid, Auggie, Cline, Mistral Vibe, Amp |

Claude Code and Codex need a small adapter, which the settings page installs for you. [Paseo](https://paseo.sh) works too, for Claude (with several accounts), Codex and Antigravity. Sign in to a CLI in a terminal once before you use it here, and update it if the check says it does not speak the protocol.

Unless you choose another mode, Claude Code, Antigravity and OpenCode sessions start in one that asks before it acts. Codex starts in **Work in its folder**: it works inside that folder without asking, and anything outside it, your game included, is blocked or asked first. Other CLIs start in their own default mode. Full-access modes are never offered. A CLI's own settings can still let it act without asking.

[Chat with an agent](docs/guide/chat.md) has the setup, example messages and what the agent receives.

## Use it from your agent's terminal

Install the skill that teaches your agent where files go. Run one of these in your game repo.

Any agent that reads skills:

```sh
npx skills add 2kages/assetcrew
```

It lists six skills: `assetcrew` is the one you need, and the others generate, compare or export assets. Add `--skill assetcrew` to install only that one.

Claude Code, from its plugin marketplace:

```
/plugin marketplace add 2kages/assetcrew
/plugin install assetcrew@assetcrew
```

The `assetcrew` command comes from your clone. Run this in the AssetCrew folder:

```sh
pnpm run link-cli        # puts `assetcrew` in ~/.local/bin
pnpm run install-skill   # optional: links the skills from the clone, so `git pull` updates them
```

`link-cli` tells you when `~/.local/bin` is not on your PATH. `install-skill` links into `~/.claude/skills` and `~/.agents/skills`, and needs `~/.claude` or `~/.agents` to exist.

Then, inside your game repo:

```sh
assetcrew redo              # what you sent back, with the note and the file it is about
assetcrew project which     # project id, layout, server URL
assetcrew approved          # what the game may import; --json gives absolute paths
```

`assetcrew redo` is where an agent starts. It writes each fix as a new round, version or candidate, never over the old file. The item then leaves the list and waits for you in the studio. Agents do not approve.

Maps and 3D models have no approval yet, so `assetcrew approved` does not list them.

[Work from an agent's terminal](docs/guide/agent-workflow.md) walks through the loop. The full rules for agents are in [docs/sync.md](docs/sync.md), and the HTTP API is in [docs/contract.md](docs/contract.md).

## Bring your own game

Keep the assets under `asset-studio/` in the game repo and the import needs no config:

```
asset-studio/
  entities/<id>/entity.json                 {kind, names{en,vi}, group?, level?, fields{}}
  entities/<id>/concept/r<N>/<KEY>.png      concept round N, options A/B/C  (+ round.json: prompt, model, cost)
  entities/<id>/anim/<slot>/v<NN>/0001.png  frames, or one .mp4 / .webm / .glb  (+ meta.json: fps, anchor, model, cost)
  entities/<id>/model/<name>.glb
  audio/<sound|music|voice>/<id>/v<NN>/<take>.ogg
  maps/<id>.png
  ui/<group>/<name>.png  ·  ui/tokens.json  ·  design/design-system.yaml
```

In the project switcher choose **Import game**, pick the folder, then **Check** and **Import**. To check a folder from a terminal:

```sh
assetcrew import scan /path/to/my-game
```

A game with another layout is added as a draft, and an agent writes a mapping from your folders to the studio. Your files are not moved. [Bring your own game](docs/guide/your-game.md) has each step, and [docs/import.md](docs/import.md) the exact rules. [`examples/lanternwood`](examples/lanternwood) is a complete example of the standard layout.

Large games stay sorted by category, feature and tags, with an Inbox for what is new. See [docs/organize.md](docs/organize.md).

<img src="docs/screenshots/organize.webp" width="720" alt="Game UI parts grouped by category and feature, with tags and an Inbox">

## Plugins

A plugin adds tools that run on an asset, agent skills, or an adapter for a game with its own file formats. These come with the repo:

| Plugin | What it adds |
|---|---|
| [`concept-art`](plugins/concept-art/) | skill: concept rounds, refinements, turnaround sheets, maps and UI parts in the game's style |
| [`game-audio`](plugins/game-audio/) | skill: sound effect takes, music loops and voice lines |
| [`sprite-animation`](plugins/sprite-animation/) | skill: one character image, or your own clip, to transparent frames, with checks for foot drift, loop seam and key halo |
| [`concept-match`](plugins/concept-match/) | skill: compare an animation with its concept; the differences show beside Approve |
| [`spritesheet`](plugins/spritesheet/) | tool and skill: frames to an atlas plus data for Phaser 3, PixiJS, Godot 4, Unity or a plain grid |
| [`image-tools`](plugins/image-tools/) | tools: WebP, PNG compression, resize, trim |

`concept-art`, `game-audio` and `sprite-animation` can call paid APIs with your key. Their READMEs list prices, and `--dry-run` prints the request and an estimate without sending it.

Run a tool from the **Tools** page, or from a terminal while the studio is running:

```sh
assetcrew tool ls
assetcrew tool run spritesheet/export-sprite-sheet --project lanternwood --entity bramble --slot attack
```

Export every approved animation at once, from the AssetCrew folder:

```sh
node plugins/spritesheet/scripts/export-approved.mjs --project lanternwood --engine phaser --out /path/to/my-game/anim
```

Add your own with **Settings → Plugins → Add folder**. Plugins run with your user's rights, so read one before you add it. [docs/plugins.md](docs/plugins.md) shows how to write one, starting from three small files.

## Requirements

The studio itself needs the first two rows.

| | Needed for | Notes |
|---|---|---|
| Node.js 22+ | everything | the `spritesheet` export script needs 22.18+ |
| pnpm 8+ | everything | a newer pnpm switches to the version pinned in `package.json` |
| Python 3.9+ | `concept-art`, `concept-match`, `game-audio`, `sprite-animation` | `concept-art` and `game-audio` use only the standard library |
| `numpy`, `pillow` | `sprite-animation`, `concept-match` | `python3 -m pip install numpy pillow`; `scipy` is optional |
| ffmpeg | `game-audio`, `sprite-animation` | `brew install ffmpeg` or `apt install ffmpeg` |
| pngquant | the PNG compression tool | optional |
| `RUNWARE_API_KEY` | generating images, video and audio | OpenAI and Gemini keys also work for `concept-art`, but those two are not tested live |
| an agent CLI, or [Paseo](https://paseo.sh) | the chat panel | optional |

Put keys in the environment, or save them under **Settings → Plugins**.

## Configuration

Every variable is optional. These are the common ones; [Settings and help](docs/guide/settings-and-help.md) lists all of them.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8790` | port of the studio; the CLI reads it too |
| `ASSETCREW_DATA` | `.data` | review state, sandboxes, caches |
| `ASSETCREW_PLUGIN_DIRS` | | extra plugin folders, separated like `PATH` |
| `ASSETCREW_WEEK_BUDGET` | no limit | weekly amount in USD to show spending against; it does not stop a generator |

Spending is the sum of the `costs*.jsonl` files in the game repo. The bundled generator plugins write them.

## Security

The server binds `127.0.0.1`. It treats a request as local when the connection comes from this computer, the `Host` is localhost and no proxy header is present. Other websites cannot call it.

To review from another device, put a key in `~/.config/assetcrew/key`, run an HTTP proxy in front such as `tailscale serve` or a Cloudflare tunnel, and open `/?key=<key>` once. Never use a raw TCP forward such as `ssh -R`: it makes a remote request look local.

[SECURITY.md](SECURITY.md) covers game files, plugins, agents and how to report a vulnerability.

## How it works

```
 game repo                        AssetCrew                              you
 ─────────                        ─────────                              ───
 asset-studio/… or own layout ──▶ adapter reads the files          ──▶ web UI
                                  .data/<project>/                 ◀── picks, approvals, notes
        ▲                          overlay.json + events.jsonl
        │ new versions            assetcrew redo ──────────────────▶ your agent
        └──────────────────────────────────────────────────────────────┘
                                  assetcrew approved ──────────────▶ your game's import script
```

- `apps/server` is the Node and Hono API: the `native` adapter, review state, file serving, chat bridge and plugin loader.
- `apps/web` is the React UI, in English and Vietnamese. It also works on a phone.
- `packages/` holds the CLI, the shared types and the plugin SDK.
- `skills/assetcrew` is the skill agents install.

Entity kinds, animation slots and stages are data in `project.yaml`, so the same studio fits different kinds of games.

Delete `.data/lanternwood` and restart to put the demo back to its first state.

## Contributing

Bug reports, plugins and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) has the setup and how a change gets in. If you review your own game with AssetCrew, there is an issue form to [show it](https://github.com/2kages/assetcrew/issues/new/choose).

## License

The code is under the [MIT license](LICENSE). The demo assets in `examples/lanternwood` are [CC0 1.0](examples/lanternwood/LICENSE). The four games in the showcase are not part of this repo: their names and art belong to their owner and are not covered by either license.

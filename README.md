**English** · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

<p align="center">
  <img src="docs/media/banner.webp" width="100%" alt="AssetCrew, the review desk for game art, animation and sound made by AI agents. A fox archer is framed and approved, a moss knight is mentioned with @, a shadow wolf is sent back with the note: the feet slide">
</p>

<p align="center">
  <b>Point at an asset. Tell your agent what to change. Ship only what you approved.</b><br>
  A local web app for you and Claude Code, Codex, Antigravity or another agent CLI. Free and open source.<br>
  The demo needs no account and no API key.
</p>

<p align="center">
  <a href="https://assetcrew.2kages.com/"><b>Try the online demo</b></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#four-games-in-the-same-studio">Games</a> ·
  <a href="#ask-your-agent">What to say</a> ·
  <a href="#guides">Guides</a> ·
  <a href="#known-limits">Known limits</a>
</p>

<img src="docs/media/assetcrew.webp" width="100%" alt="Two versions of a wolf's walk play side by side. Then how it got there: the walk is mentioned in the chat with a complaint, the agent fixes it, the new version lands beside the old one and is approved">

<p align="center">
  A real session: one message, <i>"The feet slide. Plant each paw."</i><br>
  The new version was there after about seven and a half minutes. The agent repaired the frames it had, so nothing was generated or paid for.
</p>

<p align="center">
  Made for our own games: play <a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme"><b>Overcleave</b></a> in your browser,
  get <b>Titan Blood</b> on the <a href="https://apps.apple.com/app/titan-blood-td/id6829691445">App Store</a> or <a href="https://play.google.com/store/apps/details?id=com.titanbloodtd.game">Google Play</a>,<br>
  or <a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list"><b>join the wishlist</b></a> for One Sword Sect and Land of Twenty Shrines.
</p>

## Quick start

**Let your agent do it.** Paste this into Claude Code, Codex, Antigravity or any agent that can run commands. You only look and approve.

```text
Set up AssetCrew for me: https://github.com/2kages/assetcrew
Clone it, read docs/guide/getting-started.md and follow the prompt at its top:
install it, link the `assetcrew` command and the skills, start the studio in the
background, and check that it answers.
Then ask me for the folder of my game and bring it in as docs/guide/your-game.md
says. Do not move or rename anything in my game, do not approve anything, and ask
before you spend money.
At the end give me the address and tell me what to look at first.
```

**Or by hand.** You need Node.js 22 or newer and pnpm.

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

Open <http://127.0.0.1:8790>. The demo game, Lanternwood, opens with a review in progress: approved heroes, a walk cycle whose new version waits for you, an attack sent back with a note, and sounds still pending.

## What it does

Agents make game art faster than anyone can look at it. Judging it still takes a person: do the feet slide, does this boss belong in this game, which of the ten versions is the one? In a long chat those answers scroll away. AssetCrew keeps every version on one page, the chat beside it, and your notes and approvals on the asset.

### Mention an asset, or several, in the chat

Press `@` on any concept, animation, sound, map or UI part. The agent gets the file paths, the review state, your note, and a picture where there is one. Mention two and ask for something that needs both.

<img src="docs/screenshots/chat.webp" width="100%" alt="Two options the agent drew of a fox archer riding a shadow wolf, one of them approved, and a follow-up message that mentions two assets">

<p align="center"><i>"Draw Fennick riding Thornhound. 2 options."</i> One message, two pictures, 2 minutes 10 seconds, $0.14. <a href="docs/guide/chat.md">How the chat works</a></p>

### See what is wrong with a movement

Play it at quarter speed, step through the frames, and turn on ghosts of the frame before and after. The line shows where the feet should stand. What the tools measured shows beside Approve and never decides for you.

<img src="docs/media/clip-player.webp" width="100%" alt="A walk cycle slowed down to a quarter, with the previous frame in red and the next one in cyan, then a line under the feet">

### Lay it over its concept

Two versions play on one clock, side by side, over each other or blinking. Do the same with the concept to see what the design lost on the way.

<img src="docs/media/clip-overlay.webp" width="100%" alt="An idle animation beside its concept, then laid over it, then the two taking turns">

<p align="center"><a href="docs/guide/reviewing.md">Everything you can check, and how</a></p>

### Stand it on your map

A character that looks fine on a checkerboard can vanish in the scene. Put it on one of your maps, drag it into place, set its size, and stand a second one beside it.

<img src="docs/media/clip-on-a-map.webp" width="100%" alt="The fox archer is dragged along a forest path on a painted map, then a shadow wolf is placed near it">

### Send it back, or ship it

A note stays on the asset until you approve a version. `assetcrew redo` hands it to any agent, and the new version arrives next to the one you rejected. `assetcrew approved` lists the approved files for your import script. Agents are told never to approve; that click is yours.

### Start with skills made for game assets

They come with the repo and work in the chat and in your agent's terminal.

| Skill | What you get | Cost |
|---|---|---|
| [`concept-art`](plugins/concept-art/) | characters, enemies, props, maps and UI parts in your game's style, as options A, B and C | under a cent to about $0.07 a picture, or [nothing](docs/guide/generating.md#no-api-key) with pictures from another tool |
| [`sprite-animation`](plugins/sprite-animation/) | one character image to transparent idle, walk or attack frames, checked for foot drift, loop seam and key halo | about $0.08 to $0.40 a clip, or nothing with your own clip |
| [`game-audio`](plugins/game-audio/) | sound effect takes, music loops, voice lines | paid API, or nothing with your own recordings |
| [`concept-match`](plugins/concept-match/) | which design details an animation kept, changed or lost | uses your agent |
| [`spritesheet`](plugins/spritesheet/) | atlases and data for Phaser, PixiJS, Godot and Unity | free, local |
| [`image-tools`](plugins/image-tools/) | WebP, PNG compression, resize, trim | free, local |

Paid calls use your own key, and `--dry-run` shows the request and an estimate first. Already use another generator? One prompt [brings its output in](docs/guide/generating.md#bring-output-from-another-generator) for review.

### Watch the whole loop, with sound

https://github.com/user-attachments/assets/cfc41045-c9d8-4f86-8007-0122cbfffde2

<p align="center">49 seconds, real Claude Code sessions; typing sped up, waiting cut. The music is the demo game's theme. <a href="docs/media/assetcrew.mp4">The file</a></p>

## Four games in the same studio

A tower defense game, a pixel art deckbuilder, a slot-machine roguelite and a 3D action RPG, all reviewed here.

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="Titan Blood, Overcleave, Land of Twenty Shrines and One Sword Sect opened one after the other, each with two versions compared or a 3D clip playing"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="Bosses of Titan Blood as cards with their review state"><br><b><a href="https://apps.apple.com/app/titan-blood-td/id6829691445">Titan Blood</a></b>: 83 characters, towers and effects</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="Pixel art enemies of Overcleave grouped by where they appear"><br><b><a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme">Overcleave</a></b>: enemies grouped by where they appear</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="Units of Land of Twenty Shrines as cards"><br><b><a href="https://firstgame.lab.kiennt.com/?utm_source=assetcrew&amp;utm_medium=readme">Land of Twenty Shrines</a></b>: units, read from the folders the game already had</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="A character of One Sword Sect with concept, model and animation stages"><br><b><a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list">One Sword Sect</a></b>: concept, 3D model and clips on one page</td>
</tr>
</table>

More pictures and clips are in the [showcase](docs/showcase.md). The games are made by [2kages](https://2kages.com/?utm_source=assetcrew&utm_medium=readme).

## Three results from the demo

Made with `concept-art` and the model `gemini-nano-banana-2.1`. The text is the subject part of each prompt, copied from the `round.json` next to the picture; the game's shared style prompt goes in front of it.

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
</table>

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

## Use it from your agent's terminal

Run one of these in your game repo. It installs the skill that teaches your agent where files go.

```sh
npx skills add 2kages/assetcrew                 # any agent that reads skills
```

```
/plugin marketplace add 2kages/assetcrew        # Claude Code
/plugin install assetcrew@assetcrew
```

The `assetcrew` command comes from your clone: run `pnpm run link-cli` there once. Then, inside your game repo:

```sh
assetcrew redo              # what you sent back, with the note and the file it is about
assetcrew approved          # what the game may import; --json gives absolute paths
```

Each fix is written as a new round or version, never over the old file. [Work from an agent's terminal](docs/guide/agent-workflow.md) walks through the loop.

## Bring your own game

Choose **Import game** in the project switcher and pick the folder. A game that keeps its assets under `asset-studio/` needs no config. For any other layout an agent writes a mapping, and your files are not moved. [Bring your own game](docs/guide/your-game.md) has each step and the standard layout; [`examples/lanternwood`](examples/lanternwood) is a complete example.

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

The studio runs on your machine, answers only on `127.0.0.1`, and keeps its review state in its own folder. New files in your game come from your agent, not from the studio. Nothing is uploaded unless you use the chat or a generator that calls an online API.

Reference: [settings, keys and environment variables](docs/guide/settings-and-help.md) · [what the skills need](docs/guide/generating.md#before-you-start) · [write a plugin](docs/plugins.md) · [rules for agents](docs/sync.md) · [HTTP API](docs/contract.md) · [security](SECURITY.md)

## Known limits

- **Agents in the chat.** Tested with a real chat: Claude Code, Codex, Antigravity, Grok and OpenCode. Listed but not tested yet: Gemini, Cursor, Copilot, Qwen, Kimi, Goose, Kiro, Factory Droid, Auggie, Cline, Mistral Vibe and Amp.
- **Generators.** Tested live with Runware only. OpenAI and Gemini keys are supported by `concept-art` but not tested live.
- **Windows.** The automated tests pass, but nobody has used it daily yet. WSL is the safe choice.
- **Maps** have one current file, without versions to compare. **3D models** have no approval yet.
- **Checks measure, they do not judge.** Look at faces, hands and movement yourself.

## Contributing

Bug reports, plugins and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) has the setup and how a change gets in. If you review your own game with AssetCrew, there is an issue form to [show it](https://github.com/2kages/assetcrew/issues/new/choose).

## License

The code is under the [MIT license](LICENSE). The demo assets in `examples/lanternwood` are [CC0 1.0](examples/lanternwood/LICENSE). The four games in the showcase are not part of this repo: their names and art belong to their owner and are not covered by either license.

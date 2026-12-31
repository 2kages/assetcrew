# Getting started

This guide takes you from nothing to your first review. An agent installs and starts the studio; you look around and review a few assets of the demo game, Lanternwood.

> [!TIP]
> **Fastest: let your agent do it.** It installs the studio, starts it and tells you what waits for review in the demo; looking at the assets and approving them stays with you.

```text
Set up AssetCrew on this computer and start it.

1. Check that Node.js 22 or newer, pnpm 8 or newer and git are installed. If one is missing, tell me and ask before you install it.
2. If this folder is already an AssetCrew clone, or has an assetcrew folder, use that and delete nothing in it.
   Otherwise run: git clone https://github.com/2kages/assetcrew.git
3. In the assetcrew folder, read "Quick start" in README.md, then run: pnpm install
4. Run: pnpm run link-cli
   Then run: pnpm run install-skill
   If either prints a note or an error (folder not on PATH, nothing was linked), tell me what it says and how to fix it. Do not edit my shell files without asking.
5. See if a studio already runs: curl -s http://127.0.0.1:8790/api/projects
   - It answers with a list of projects: do not start a second one, and tell me.
   - Another program uses the port: use PORT=8791, here and in every address and command below.
   - Nothing answers: run pnpm start in the background, so that it keeps running after your reply, with its output in a log file. It builds the web app first. Wait for the line "AssetCrew on http://127.0.0.1:...", then run the curl again. If the line is not there after 3 minutes, show me the end of the log.
6. Find what waits for review in the demo:
   packages/cli/bin/assetcrew entity ls --project lanternwood --state pending
   curl -s http://127.0.0.1:8790/api/p/lanternwood/overview
   The first lists characters, enemies and towers. The second has counts per kind; use it for maps, UI and audio.

Do not approve, choose or send back anything: that is my job. Do not generate any asset. Do not use sudo. If you have to stop the studio, stop only the process on its port whose working folder is inside the assetcrew folder.

Report: the address to open, what waits for review (entity, stage and version, then counts for maps, UI and audio), where the log file is, how to stop the studio and how to start it again, and anything that failed.
```

- Paste it in your agent's terminal (Claude Code, Codex, Antigravity or another), in the folder where you keep your projects. The agent may ask you to allow downloads and local commands.
- When it reports, open the address it gives, normally <http://127.0.0.1:8790>, and do [your first review](#your-first-review).

## Ask your agent

Later jobs. Paste these in your agent's terminal in the AssetCrew folder, not in the studio chat: some of them stop the studio. If your studio uses another port than 8790, say so.

| Job | What to say |
|---|---|
| Show me what I sent back | "Run `packages/cli/bin/assetcrew redo --project lanternwood` and explain each item in one line. Only list them. Change nothing and generate nothing." |
| Start the studio | "Check if AssetCrew answers on http://127.0.0.1:8790. If not, run `pnpm start` in the background, wait until it answers, and give me the address." |
| Update | "Update AssetCrew. Run `git pull` first; if it fails or local changes are in the way, change nothing and show me. Then stop the studio (only the process on its port whose working folder is inside this AssetCrew folder), run `pnpm install`, and run `pnpm start` in the background. Never delete `.data`. Check that it answers." |
| Reset the demo | "Reset the demo: stop the studio (only the process on its port whose working folder is inside this AssetCrew folder), delete only `.data/lanternwood`, run `pnpm start` in the background. Then show me `git status examples/lanternwood` and delete nothing there." |
| Add my game | Use the prompt in [your-game.md](your-game.md). |

## Contents

- [Ask your agent](#ask-your-agent)
- [Your first review](#your-first-review)
- [What the states mean](#what-the-states-mean)
- [Around the screen](#around-the-screen)
- [Change the language](#change-the-language)
- [Reset the demo](#reset-the-demo)
- [Install by hand](#install-by-hand)
- [Stop, restart, update by hand](#stop-restart-update-by-hand)
- [Where to go next](#where-to-go-next)

## Your first review

This part is yours: looking and deciding. It takes about ten minutes and matches a fresh demo. Your clicks are saved in the `.data` folder of AssetCrew. The images and sounds in the game folder are not changed, moved or deleted. You can [reset the demo](#reset-the-demo) at any time.

Open the address from your agent's report. Lanternwood opens on its **Overview** page.

### 1. Pick and approve a concept

1. In the sidebar, unfold **Towers & shrines** and click **Wind-Bell Totem**.
2. Under **Concept** you see **Round 1** with the options A, B and C. The state is **Pending review**. The **Approve** button beside the heading is off, because no option is chosen yet.
3. Click an image to see it full size. Press → and ← to go through the options, then Esc to close.
4. Under the option you like, click **Approve 1A**, **Approve 1B** or **Approve 1C**.

The option now shows **Chosen** and the concept shows **Approved**. A small **Saved** message confirms it.

**Choose** is different: it marks an option as your favorite but does not approve it.

### 2. Compare two versions of an animation

An animation can have several versions. The demo has a walk cycle that was sent back once and has a new version waiting.

1. Unfold **Gloam creatures** and click **Thornhound**. Scroll to **Animation**, then **Walk**.
2. A yellow box says what was asked and what came back: "You asked: Feet slide on the walk loop. Paws must plant and stay put while the body moves. (v01). New: v02".
3. In that box, click **Compare**. Both versions play side by side, in step.
4. Look at the paws. Set the zoom to **2×** if you need to. Drag the slider to stop on a frame.
5. Click **Approve v02** if you think it fixes the slide. Close the dialog with Esc.

**Walk** is now approved, v02 has a ★ and the yellow box is gone. The old request is closed; open **History** at the bottom of the page to read it. The files of v01 are still there.

The **Animation** dot at the top stays empty, because Thornhound has no **Death** animation yet.

<img src="../media/clip-compare.webp" width="100%" alt="Two versions of a walk cycle play side by side in the Compare dialog, then one is approved">

If you do not like v02 either, click **Send back v02** instead.

### 3. Send an animation back with a note

1. Under **Towers & shrines**, click **Firefly Hive**. Scroll to the **Attack** animation, version v01.
2. Next to the player, **Worth a look** lists what a tool noticed. The first line says "Touches the right edge in frames 18-31: is something cut off?" Click **Show frame 18** beside it. The player stops there, so you can judge for yourself.
3. On the same line, click **Send back for this**. The state changes to **Redo**, and that sentence becomes your note.
4. Click in the note and add what you want, for example "Keep the whole burst inside the frame." Click anywhere outside the box to save it.

A check never sends anything back by itself. You could also have approved v01 as it is.

To send something back for your own reason, click **Send back v01** and write in the **What should change?** box.

### 4. See what an agent sees

An agent reads your requests with one command. In your agent's terminal, in the AssetCrew folder, say:

```text
Run "packages/cli/bin/assetcrew redo --project lanternwood" and tell me what I sent back. Only list it. Change nothing and generate nothing.
```

You can also run the command yourself. Your request is in the list, next to the ones the demo came with:

```
anim    firefly-hive/attack v01  asset-studio/entities/firefly-hive/anim/attack/v01
        Touches the right edge in frames 18-31: is something cut off? Keep the whole burst inside the frame.
```

The command only prints the list. It does not start an agent. When an agent adds a v02, the item leaves this list and shows as **Pending review** in the studio.

The other guides write `assetcrew` without the folder. That works in any folder after `pnpm run link-cli`, which the setup prompt runs. It puts the command in `~/.local/bin` and tells you if that folder is not on your PATH. [agent-workflow.md](agent-workflow.md) covers the full loop.

### 5. Listen to a sound

1. Click **Audio** in the sidebar and find **Bramble Rally** under **Voice**. It has two takes, A and B.
2. The **Approve** button is off, because you have not heard a take yet.
3. Click ▶ on take A, then on take B. Starting one stops the other.
4. The button now names the take you played last, for example **Approve v01 B**. Click it to approve that take.

You have now used every basic review action. [reviewing.md](reviewing.md) explains each page in full.

## What the states mean

| Dot | State | Meaning | Who acts next |
|---|---|---|---|
| Empty circle | **Missing** | Nothing has been made yet. | You or your agent |
| Yellow | **Pending review** | There is something to look at, and nobody has decided. | You |
| Green | **Approved** | You approved these exact files. The game may use them. | Nobody |
| Red | **Redo** | You sent it back. | Your agent |

An entity can have several animations but has one dot for **Animation**. It shows the state that is furthest from done: missing first, then redo, then pending, then approved. So an entity can look **Missing** while one of its animations waits for you. The entity page shows a dot per animation.

## Around the screen

<img src="../screenshots/guide-overview.webp" width="100%" alt="The Overview page of Lanternwood: sidebar on the left, the Design system card, then a table of asset kinds and stages with colored counts">

### Sidebar

The project switcher is at the top, with **Import game** below it. A fresh clone has one project, Lanternwood. The pages are:

| Page | What is there |
|---|---|
| **Overview** | How much of the design system is filled in, then a table of every kind of asset by stage, with a count per state. Click a count to open the list behind it. At the bottom, **Not generated yet** lists each entity or sound with the stage that has nothing. |
| **Game UI** | The design system, and UI parts such as buttons and icons. |
| **Entities** | Characters, enemies, towers. The kinds come from the project; Lanternwood has **Heroes**, **Gloam creatures** and **Towers & shrines**. Click a kind to see all its entities as cards, click ▸ to unfold it in the sidebar, or type in **Search by name**. |
| **Maps** | Map images. |
| **Audio** | Sounds, music and voice lines. |
| **Agent** | Chat sessions and the skills your agent can use. |
| **Tools** | Tools from plugins, such as sprite sheet export and image compression. |
| **Settings** | Language, theme, chat agents and plugins. |

### Entity page

Click an entity to see everything it has: concept images, a 3D model if there is one, and its animations. The dots at the top show the state of each stage.

**Next item to review** is the purple button at the top of an entity page. It scrolls to the next concept or animation that waits for you on this entity. When you have been to all of them, it opens the next entity with something pending. It covers entities only, not sounds, maps or UI parts.

### Chat panel

On a wide window it is on the right. **Collapse chat** hides it and **Open chat** brings it back. On a narrower window, the **Chat** button at the top opens it. Without an agent it says **Chat needs an agent**, and the rest of the studio still works. See [chat.md](chat.md).

On a phone, the main pages are in a bar at the bottom, and **More** opens the full sidebar.

## Change the language

1. Click **Settings** in the sidebar.
2. On the **General** tab, next to **Language**, choose **English** or **Tiếng Việt**.

The studio changes at once. The first time, it follows the language of your browser. Your choice, and the **Theme** (**Dark** or **Light**), are saved in this browser only.

## Reset the demo

Ask your agent with the message in [the table](#ask-your-agent). By hand:

1. Stop the studio: press Ctrl+C in its terminal, or ask the agent that started it.
2. In the AssetCrew folder, delete `.data/lanternwood`:

   ```sh
   rm -rf .data/lanternwood
   ```

3. Run `pnpm start` again.

The demo is back in its first state. This removes your approvals, notes, image edits and tool results in Lanternwood. Your own games have their own folders in `.data` and are not touched.

- Stop the studio first. While it runs, it keeps the review state in memory and writes it back.
- Files that an agent made for the demo stay: new versions in `examples/lanternwood` (`git status` lists them), and UI parts and design changes from the chat in `.data/sandbox/lanternwood`.

## Install by hand

You need Node.js 22 or newer, pnpm 8 or newer, and macOS or Linux. On Windows the automated tests pass, but nobody has used it daily yet; WSL is the safe choice. The studio and the demo need no account, API key or agent. Generators and the chat have their own requirements, listed in [Making assets](generating.md#before-you-start) and [Chat with an agent](chat.md).

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

`pnpm start` builds the web app, then starts the server. It is ready when the terminal prints `AssetCrew on http://127.0.0.1:8790`. Open that address and leave the terminal open while you use the studio.

If the terminal says that port 8790 is already in use, start with `PORT=8791 pnpm start` and open that port instead.

Two optional commands, once each: `pnpm run link-cli` lets you type `assetcrew` in any folder, and `pnpm run install-skill` teaches your agents how to work with the studio.

## Stop, restart, update by hand

To stop, press Ctrl+C in the terminal that runs the studio. If an agent started it in the background, ask the agent to stop it.

To start again, run `pnpm start` in the AssetCrew folder. Your review state is still there.

To update to a newer version:

1. Stop the studio.
2. In the AssetCrew folder, run:

   ```sh
   git pull
   pnpm install
   pnpm start
   ```

3. Reload the page in your browser.

Git ignores the `.data` folder, so an update keeps your review state. Do not delete `.data` to fix a problem: it holds every approval and note of every game.

## Where to go next

- [reviewing.md](reviewing.md): every review page and control.
- [your-game.md](your-game.md): add your own game.
- [chat.md](chat.md): work with an agent beside your assets.
- [agent-workflow.md](agent-workflow.md): use an agent in your own terminal.
- [generating.md](generating.md): make concepts, animations and sounds.
- [exporting.md](exporting.md): get approved files into your game.
- [settings-and-help.md](settings-and-help.md): settings, plugins and problems.

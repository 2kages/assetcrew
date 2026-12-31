# Chat with an agent

The chat panel runs an agent CLI from your computer beside your assets. You point at an asset, say what you want, and the result appears in the studio for review.

> [!TIP]
> **Fastest: let your agent do it.** Press **@** on an asset and the agent gets its files, its state and your note, then makes the next version; looking at it and approving stay yours.

```text
Work on the assets I attached with @. If I attached none, read AGENTS.md in your current folder
for the project id, run `assetcrew redo --project <that id>`, show me the list and ask which one
to take.
For each asset, read my review note and open the files yourself. For an animation, look at all
frames, not only the picture you were sent. If there is no note, tell me what you see and ask
what I want changed.
Before you generate anything, tell me what you will change and what it will cost, and wait for
my answer.
Then write the result as a new version beside the old one, as the `assetcrew` skill or the rules
file named in AGENTS.md says. Never overwrite an asset file, never approve, never change a review state.
Check that the studio shows the new version, and tell me which version to look at and what you
could not fix.
```

- Where: open a project in the studio, open the chat, press **@** on one or more assets, paste the text and press Enter. No agent in the chat yet? [Set one up](#set-up-an-agent) first.
- The agent answers with a plan and a price first. It writes files only after you reply.
- Then you open the new version, compare it, and press **Approve** or send it back: [reviewing.md](reviewing.md).

## Ask your agent

Short messages work too, because the mention carries the files and your note. These fit the demo, Lanternwood. For a name that ends in a version (`v02`) or an option (`1B`), use the @ button on the asset. The others are also in the menu that opens when you type `@`, except UI components such as Moonstone.

| Job | Mention | What to say |
|---|---|---|
| Check an animation | `Thornhound · Walk v02` | Go through all frames. Do the paws plant and stay put, or do they still slide? Name the frames. Do not write any files. |
| Find lost details | `Fennick, the Fox Archer · Attack v01` and `Fennick, the Fox Archer · 1B` | Compare the animation with the concept. Which details of the costume and bow got lost? Do not write any files. |
| Test a character on a map | `Bramble, the Moss Knight` and `Mossbridge Hollow` | Would Bramble stand out on this map at game size? Compare colours and brightness and tell me what to change, if anything. Do not write any files. |
| Combine two designs | `Fennick, the Fox Archer · 1B` and `Thornhound · 1C` | Draw Fennick riding Thornhound. Keep both designs. Make a new entity for it, with three options. Tell me the price first. |
| Redo a sound | `Gloam Death` and `Hit Impact` | Make two new takes of Gloam Death. My note says what is wrong. Go for the foley sound of Hit Impact v02. Tell me the price first. |
| Redo a UI part | `Moonstone` and `Ember (currency)` | Draw a new candidate for Moonstone that follows my note. Same line weight as Ember, and readable at 48 px. Tell me the price first. |

The first three only read files and need no extra API key. The last three create files, so the agent needs something that can generate images or sound. The bundled skills do it with your own API key and cost money: [generating.md](generating.md).

Some buttons fill in the message for you. You read it and send it:

- **With concept**, next to the versions of an animation, then **Ask an agent what changed**. The agent writes the differences beside **Approve**, as checks. This needs Python with `numpy` and `pillow`, but no API key.
- **Generate with agent** on an empty animation slot. Making new pictures needs a generator.
- **New version with agent** and similar buttons on the **Game UI** page. These also need a generator. They ask the agent to save into the studio's design folder, not into the game repo.

## Contents

- Work with the agent: [messages to copy](#ask-your-agent), [open the chat](#open-the-chat), [mention assets](#mention-assets-with-), [actions and skills](#actions-and-skills-with-), [images and files](#images-and-files)
- Follow: [while the agent works](#while-the-agent-works), [permission cards](#permission-cards), [the reply](#read-the-reply), [sessions](#sessions)
- Set up: [an agent](#set-up-an-agent), [model and mode](#choose-agent-model-thinking-and-mode)
- Know: [safety](#safety), [cost](#what-it-costs)

The chat is optional. You can view, compare, approve and export without an agent. To work from your agent's own terminal instead, read [agent-workflow.md](agent-workflow.md).

## Open the chat

1. Open the chat. On a wide window it is the column on the right; press **Open chat** if it is collapsed. On a narrower window or a phone, press **Chat**.
2. Press **New session** (the plus at the top of the panel). Without an open session the panel already shows **New chat**.
3. Press @ on an asset, write your message and press Enter. Shift+Enter starts a new line. On a touch keyboard, Enter starts a new line and the send button sends.

No session exists until you send. The first message creates the session, and its first words become the title. The first answer can take half a minute while the CLI starts.

A session belongs to the project that is open. Its agent, model and thinking level are fixed from then on; only the mode can change.

## Mention assets with @

A mention hands an asset to the agent, so you do not have to paste paths or repeat your note. There are two ways to add one.

The @ button is on entity cards and pages, concept options, animation slots, sounds, maps and UI components. Press it and the chat opens with a chip above the text box. For a concept option the chip names that option. For an animation it names the version on screen, for example `Thornhound · Walk v02`.

The @ menu opens in the text box. Type `@` at the start of a word, then part of a name. The menu lists entities, sounds and maps. Accents and capitals do not matter. For a name with several words, type a hyphen where the space is: `@hollow-stag`.

- Up and Down move, Enter or Tab chooses, Escape closes. What you choose becomes a chip, and the typed `@…` disappears.
- The arrow at the end of an entity's row, or the Right key, shows its animations. The first row, marked **Whole entity**, is the entity itself. The Left key goes back.

<img src="../screenshots/guide-mention.webp" width="100%" alt="The @ menu open in the chat composer">

The menu has no versions, concept options or UI components. Use the @ button for those. A common mistake: an animation picked in the menu means its *chosen* version, which may not be the newest. In the demo, Thornhound's Walk from the menu is v01. The new v02 that waits for you comes from the @ button of the slot, while v02 is on screen.

### What the agent receives

Open **Context the agent will receive** under the text box to read it before you send. For Wren's attack it is:

```
[@Wren, the Lantern Witch · Attack v01]
project: lanternwood (/path/to/assetcrew/examples/lanternwood)
kind: hero · id: wren · slot: attack · version: v01
state: slot attack=redo · pick: v01
review note: The lantern flare is cut off in a straight line at the right edge (frames 7 to 17). Leave more room on the right, or keep the flare inside the frame.
paths:
/path/to/assetcrew/examples/lanternwood/asset-studio/entities/wren/anim/attack/v01
```

| You mention | Paths the agent gets | Picture |
|---|---|---|
| an entity | its folder and the chosen concept; the state of every stage and all open review notes | its thumbnail |
| a concept option | that option's file | that option |
| an animation | the folder of that version | the middle frame |
| a sound, music or voice item | all its takes | none, unless a PNG with the same name lies next to the first take |
| a map | the map file | the map |
| a UI component | all its files, its description, and where the game's design system is | its first image |

A mention also carries the review state, the chosen version and your review note. Maps have no note and no versions. For a sound, write which take you mean, because the mention covers all of them.

A frame-based animation arrives as one picture and a folder path. The agent has to open the other frames itself. Ask for that when the question is about motion.

### Several assets in one message

Add as many as the request needs. The chips stay above the text box while you move between pages, so you can press @ on one page, go to another and press @ there. The cross on a chip removes it. Chips are cleared when the message is sent; the agent still has them in that session.

## Actions and skills with /

Type `/` as the first character of your message. Anywhere else it is plain text. The menu lists:

- Quick actions for the asset you mentioned last, such as "Redo @…". Without a mention there are none. The same actions stand as buttons under the text box.
- Skills: those in your game repo, those of the enabled plugins, and those in your home folder.

Choosing one writes text into the box, for example "Use skill concept-art: ". Finish the sentence, then send. The **Agent** page lists the same skills with their descriptions; press one to put it in the text box.

## Images and files

Paste a picture, drop files on the text box, or press the paper clip. Use it for a reference, or for a screenshot with the problem marked.

- Up to 10 files per message, 25 MB each.
- The agent gets the file's path. PNG, JPEG, WebP and GIF pictures are also sent as an image of at most 1280 px. For fine detail, crop first or ask the agent to open the file.
- The files are stored in the studio's data folder, not in your game repo.

## While the agent works

Steps are folded into one line, such as "Ran 1 command, read 3 files". Press it to see each step. Below, the panel says that the agent is working and for how long.

You can write while it works:

| You press | What happens |
|---|---|
| Enter | The message goes out now. An agent CLI stops its current step and goes on with what you wrote. An agent run by Paseo reads it while it works. |
| Ctrl+Enter (⌘+Enter on a Mac) | The message waits in a queue above the text box and goes out when the agent finishes. |
| The stop button | The agent stops. Queued messages are held: send each one yourself. The queue runs by itself again after your next typed message. |

Each queued message can be edited, sent now or removed. The queue lives in the open browser tab: reloading the page or closing it loses the queued messages, and while you look at another session they wait.

Stopping does not undo anything. Files the agent already wrote stay.

## Permission cards

When the agent wants to do something its mode does not allow by itself, a card asks "Allow …?" and shows the command, or the file and the change. The agent waits, and the session shows **needs permission**.

- **Allow** allows this action. With a CLI run directly it is always a one-time approval. If the CLI offers none, you get an error: answer in a terminal, or deny.
- **Deny** refuses this action.

Read the whole text before you allow it. If the card says the runtime did not say which file or command this is, open the steps above it, or deny.

## Read the reply

New files appear on the asset's page by themselves. The new version is not approved: it waits for you like any other. Go on with [reviewing.md](reviewing.md).

<img src="../screenshots/chat.webp" width="100%" alt="A finished chat turn beside an asset">

In a reply, a file path the agent formats as code or as a link opens the page of the entity, sound or map it belongs to. A step that touched such a file has **Open**. You land on the entity, **Audio** or **Maps** page, not on one exact version. Paths of UI components and of files outside the project have no such link.

If the agent reports a finished asset and you do not see it, the file is probably at a path the studio does not read. Ask the agent to compare its path with the layout in [sync.md](../sync.md) and move the file.

## Sessions

Press the title at the top of the panel to see the sessions of this project, newest first. You can search by title. A dot shows whether a session is idle, running, waiting for your permission or stopped with an error. The **Agent** page has the same list.

You can leave a session and open another; the first one keeps working.

A CLI that was not used for 10 minutes is shut down. Your next message starts it again and it continues the conversation. Some CLIs cannot do that; the chat then says so, and you start a new session. The text of the old one stays readable.

## Set up an agent

You need one agent CLI, installed and signed in on the computer that runs the studio. The studio must be running.

If you already use an agent in a terminal, that CLI can be the one for the chat. Start it in the AssetCrew folder and paste this:

```text
Get an agent CLI ready for the AssetCrew chat on this computer.
CLI to set up: the one you are running in (CHANGE THIS if you want another one).
First read the section "Set up an agent" in docs/guide/chat.md in this folder.
1. Read http://127.0.0.1:8790/api/chat/agents (a plain GET request). If nothing answers, ask me
   to run `pnpm start`, or for the port I use. Find the CLI in `clis` and look at its `state`. If
   it is not in the list, stop and tell me.
2. If the state is "missing" and it is the CLI you are running in, the studio did not find the
   program: give me its full path, and I enter it in the studio. If it is another CLI, show me the
   install command from the page in its `url` field and ask before you run it. Then read the state
   again.
3. Run `pnpm run link-cli`. If it says the folder is not on my PATH, show me the line to add. Do
   not edit my shell settings without asking.
4. If the state is "adapter", ask me to press Install in Settings > Chat agents, and wait. Do not
   call the install address yourself.
5. Send a POST request to http://127.0.0.1:8790/api/chat/agents/<id>/check, with the `id` from
   step 1. It starts the CLI, sends no message to a model and can take two minutes. The answer
   has the new `state`. If it is an error, tell me what it says.
6. If the state is "signin", give me the command in its `login` field and wait. I sign in myself.
   Then repeat step 5.
Do not ask me for passwords or keys. Do not change any other setting of the studio or the CLI.
Report the final state, its `message` if there is one, and what is left for me to do.
```

If the agent gives you a path to enter, see [a CLI in an unusual place](#a-cli-in-an-unusual-place).

Two steps stay yours. You sign in to the CLI, and for Claude and Codex you press **Install …** once in **Settings**, then **Chat agents**, because it puts another program on your computer. When the agent reports `ready`, reload the studio page and [open the chat](#open-the-chat).

### Set it up by hand

1. Install the CLI from its own website and sign in once in a terminal.
2. In the studio open **Settings**, then **Chat agents**.
3. Find your CLI under **On this computer**. If you installed it while the page was open, press **Look again**.
4. If the card says **Needs an adapter**, press **Install …**. Claude and Codex need this small extra program. It is installed from npm into the studio's data folder, which can take minutes, and uses the login the CLI already has.
5. Press **Check**. The studio starts the CLI and asks for its models, which takes up to half a minute. No message is sent to a model. You then see "It works. Models: …" and the badge **Ready**.
6. Leave **Use in chat** on for the agents you want to see in the chat. Switching a CLI off also stops its running chat sessions.
7. Run `pnpm run link-cli` once in the AssetCrew folder, if you have not yet. The agent uses the `assetcrew` command to check its work.

<img src="../screenshots/guide-agents.webp" width="100%" alt="The Chat agents tab in Settings">

### What the badges mean

| Badge | What to do |
|---|---|
| **Ready** | Nothing. It answered the last check. |
| **Found, not checked yet** | Press **Check**, or start a chat with it. |
| **Needs an adapter** | Press **Install …**, then **Check**. |
| **Needs sign-in** | Run the command shown on the card in a terminal, then press **Check**. |
| **Not working** | Read the message on the card. If it says the CLI does not speak the Agent Client Protocol, update the CLI. If it says the CLI starts in a mode the chat does not allow, change the CLI's own default to a mode that asks. |
| **Not found** | Correct the command under **Command and details**. |

If the chat says **Chat needs an agent** after you installed one, press **Check again**. If that does not help, restart the studio so it can find the new program.

These agents were tested with a real chat: Claude Code, Codex, Antigravity, Grok and OpenCode. Others are listed with the note "Not tested by AssetCrew". CLIs you do not have are under **Not on this computer**, with a **Get it** link.

Chat agents can be changed only on the computer that runs the studio. From another device you can only look and press **Check**.

### A CLI in an unusual place

Open **Command and details** on its card, or **I have it: set the command** in the **Not on this computer** list. Enter the program's name or its full path, then press **Save**. **Back to the built-in command** undoes the change.

The command does not go through a shell. `~`, `$VARIABLES` and pipes have no meaning in it.

### Add another CLI

Any program that speaks the [Agent Client Protocol](https://agentclientprotocol.com) can be added.

1. Go to **Add another CLI** at the bottom of the page.
2. Enter a **Name** and a **Command**, for example `my-agent acp`.
3. Press **Add**, then **Check** on the new card.

The command runs with your rights and can read and change what you can. Add only a program you trust. To take it off the list, open **Command and details** and press **Remove**.

### Paseo

[Paseo](https://paseo.sh) is a separate app that runs agents, also under several accounts. When it is installed and running, its card shows **Running** and the chat offers its Claude, Codex and Antigravity agents. If the card shows **Not answering**, open the Paseo app or run `paseo daemon start`. You do not need Paseo to use a CLI directly.

## Choose agent, model, thinking and mode

Press the pill under the text box. It shows the current model, thinking level and mode. For a new session you can choose:

- **Agent**, and **Account** when the same agent is available in more than one way, for example directly and through Paseo.
- **Model**. The first time you open the pill for a CLI that was never checked, the studio starts it to ask for its models.
- **Thinking**, when the agent offers levels.
- **Mode**, which decides what the agent asks before it does something.

| Agent, run directly | Mode a new session starts in | Other modes |
|---|---|---|
| Claude | **Always ask**: asks before each edit or command | **Accept file edits**, **Plan mode**, **Auto mode** |
| Codex | **Work in its folder**: anything outside its folder, your game included, is blocked or asked first | **Read only**, **Auto review** |
| Antigravity | **Default** | **Accept edits**, **Auto mode**, **Plan mode** |
| OpenCode | **Build**: the studio tells it to ask before edits and commands | **Plan mode** |

You see only the modes your version of the CLI has. Other CLIs start in their own default mode. When the panel says that an agent's own settings decide what it asks, check those settings in the CLI before you let it work on a game.

In **Accept file edits** the agent edits files by itself and asks before commands. In **Auto mode** it works without asking you. In **Auto review** a reviewer model approves risky actions for you. Choose them only when you accept that.

To change what new sessions start with, open **Settings**, then **General**, and find **Default agent**. That choice is kept in your browser.

## Safety

- The agent runs on your computer, with your account and your rights.
- It starts in a scratch folder in the studio's data folder (`.data/sandbox/<project>`), not in your game repo. A guide there tells it where the game is and which rules apply.
- Finished assets go into your game repo, as new rounds or versions. The agent writes them, not the studio. UI made from the **Game UI** buttons is the exception: it goes into the studio's design folder. For the demo, the game repo is `examples/lanternwood` in your clone, so `git status` shows the new files.
- Agents are told never to overwrite a version and never to approve. These are instructions, not a lock. Keep your game under version control.
- Bypass and full-access modes are never offered.
- A CLI's own settings can still let it act without asking.
- What you send, with the pictures, goes to the provider behind your CLI.

## What it costs

AssetCrew charges nothing. The chat uses the account or key your CLI is signed in with, so each message counts against your plan or is billed by that provider.

Generators are separate: a skill that calls a paid API uses the API key you gave it. The spending on the **Overview** page counts only what generators write to the cost files in the game repo. It does not include what your agent's own account uses.
